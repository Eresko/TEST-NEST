import {
    BadRequestException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import {
    computeAccountSummary,
    computeMonthlyStats,
    roundMoney,
} from './wallet-calculator.js';
import {
    DepositInput,
    TransactionModel,
    TransferInput,
    UserWalletModel,
    WithdrawInput,
} from './wallet.types.js';

interface RawTxRow {
    id: number;
    account_from: number | null;
    account_to: number | null;
    amount: number;
    status: 'HELD' | 'COMPLETED' | 'FAILED';
    parent_id: number | null;
    created_at: Date;
}

@Injectable()
export class WalletService {
    constructor(private readonly prisma: PrismaService) {}

    async getUserWallet(name: string): Promise<UserWalletModel | null> {
        const user = await this.prisma.user.findFirst({
            where: { name },
            include: {
                accounts: {
                    orderBy: { id: 'asc' },
                    include: {
                        outgoing: {
                            include: { children: { select: { status: true } } },
                        },
                        incoming: true,
                    },
                },
            },
        });

        if (!user) {
            return null;
        }

        return {
            id: user.id,
            name: user.name,
            accounts: user.accounts.map((acc) => computeAccountSummary(acc)),
            monthlyStats: computeMonthlyStats(user.accounts),
        };
    }

    private validateAmount(amount: number): number {
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new BadRequestException('Amount must be a positive number');
        }
        const rounded = roundMoney(amount);
        if (Math.abs(rounded - amount) > 1e-6) {
            throw new BadRequestException('Amount must have at most 2 decimal places');
        }
        return rounded;
    }

    async deposit(input: DepositInput): Promise<TransactionModel> {
        const amount = this.validateAmount(input.amount);

        const tx = await this.prisma.$transaction(async (prismaTx) => {
            const accounts = await prismaTx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM accounts WHERE id = ${input.accountId} FOR UPDATE
      `;
            if (accounts.length === 0) {
                throw new NotFoundException(`Account ${input.accountId} not found`);
            }

            return prismaTx.transaction.create({
                data: {
                    accountFromId: null,
                    accountToId: input.accountId,
                    amount,
                    status: 'COMPLETED',
                    createdAt: new Date(),
                },
            });
        });

        return {
            id: tx.id,
            amount: roundMoney(tx.amount),
            status: tx.status,
            createdAt: tx.createdAt,
        };
    }

    async withdraw(input: WithdrawInput): Promise<TransactionModel> {
        const amount = this.validateAmount(input.amount);

        const tx = await this.prisma.$transaction(async (prismaTx) => {
            const accounts = await prismaTx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM accounts WHERE id = ${input.accountId} FOR UPDATE
                `;
            if (accounts.length === 0) {
                throw new NotFoundException(`Account ${input.accountId} not found`);
            }

            const available = await this.computeAvailableInTx(
                prismaTx,
                input.accountId,
            );
            if (available < amount) {
                throw new BadRequestException('Insufficient available funds');
            }

            return prismaTx.transaction.create({
                data: {
                    accountFromId: input.accountId,
                    accountToId: null,
                    amount,
                    status: 'COMPLETED',
                    createdAt: new Date(),
                },
            });
        });

        return {
            id: tx.id,
            amount: roundMoney(-tx.amount),
            status: tx.status,
            createdAt: tx.createdAt,
        };
    }

    async transfer(input: TransferInput): Promise<TransactionModel> {
        const amount = this.validateAmount(input.amount);

        if (input.fromAccountId === input.toAccountId) {
            throw new BadRequestException('Cannot transfer to the same account');
        }

        const tx = await this.prisma.$transaction(async (prismaTx) => {
            const [firstId, secondId] =
                input.fromAccountId < input.toAccountId
                    ? [input.fromAccountId, input.toAccountId]
                    : [input.toAccountId, input.fromAccountId];

            const lockedAccounts = await prismaTx.$queryRaw<
                Array<{ id: number; currency: string }>
            >`
        SELECT id, currency FROM accounts WHERE id IN (${firstId}, ${secondId}) ORDER BY id ASC FOR UPDATE
      `;

            const fromAcc = lockedAccounts.find((a) => a.id === input.fromAccountId);
            const toAcc = lockedAccounts.find((a) => a.id === input.toAccountId);

            if (!fromAcc) {
                throw new NotFoundException(
                    `Source account ${input.fromAccountId} not found`,
                );
            }
            if (!toAcc) {
                throw new NotFoundException(
                    `Destination account ${input.toAccountId} not found`,
                );
            }
            if (fromAcc.currency !== toAcc.currency) {
                throw new BadRequestException(
                    `Currency mismatch: cannot transfer from ${fromAcc.currency} to ${toAcc.currency}`,
                );
            }

            const available = await this.computeAvailableInTx(
                prismaTx,
                input.fromAccountId,
            );
            if (available < amount) {
                throw new BadRequestException('Insufficient available funds');
            }

            return prismaTx.transaction.create({
                data: {
                    accountFromId: input.fromAccountId,
                    accountToId: input.toAccountId,
                    amount,
                    status: 'COMPLETED',
                    createdAt: new Date(),
                },
            });
        });

        return {
            id: tx.id,
            amount: roundMoney(tx.amount),
            status: tx.status,
            createdAt: tx.createdAt,
        };
    }

    private async computeAvailableInTx(
        prismaTx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
        accountId: number,
    ): Promise<number> {
        const rows = await prismaTx.$queryRaw<RawTxRow[]>`
      SELECT t.id, t.account_from, t.account_to, t.amount, t.status, t.parent_id, t.created_at
      FROM transactions t
      WHERE t.account_from = ${accountId} OR t.account_to = ${accountId}
    `;

        const closedParentIds = new Set<number>();
        for (const r of rows) {
            if (
                r.parent_id !== null &&
                (r.status === 'COMPLETED' || r.status === 'FAILED')
            ) {
                closedParentIds.add(r.parent_id);
            }
        }

        let balance = 0;
        let activeHeld = 0;

        for (const r of rows) {
            if (r.account_to === accountId && r.status === 'COMPLETED') {
                balance += r.amount;
            }
            if (r.account_from === accountId) {
                if (r.status === 'COMPLETED') {
                    balance -= r.amount;
                } else if (r.status === 'HELD' && !closedParentIds.has(r.id)) {
                    activeHeld += r.amount;
                }
            }
        }

        return roundMoney(balance - activeHeld);
    }
}
