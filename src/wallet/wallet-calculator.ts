import {
    AccountModel,
    MonthlyStatModel,
    TransactionModel,
} from './wallet.types.js';

export interface TxRecord {
    id: number;
    accountFromId: number | null;
    accountToId: number | null;
    amount: number;
    status: 'HELD' | 'COMPLETED' | 'FAILED';
    parentId: number | null;
    createdAt: Date;
}

export interface AccountWithTx {
    id: number;
    currency: string;
    incoming: TxRecord[];
    outgoing: Array<TxRecord & { children: Array<{ status: string }> }>;
}

export function roundMoney(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeAccountSummary(acc: AccountWithTx): AccountModel {
    let balance = 0;
    let activeHeldOutgoing = 0;
    const transactions: TransactionModel[] = [];

    for (const tx of acc.incoming) {
        if (tx.status === 'COMPLETED') {
            balance += tx.amount;
        }
        transactions.push({
            id: tx.id,
            amount: roundMoney(tx.amount),
            status: tx.status,
            createdAt: tx.createdAt,
        });
    }

    for (const tx of acc.outgoing) {
        if (tx.status === 'COMPLETED') {
            balance -= tx.amount;
        } else if (tx.status === 'HELD') {
            const isClosed = tx.children.some(
                (c) => c.status === 'COMPLETED' || c.status === 'FAILED',
            );
            if (!isClosed) {
                activeHeldOutgoing += tx.amount;
            }
        }

        if (tx.accountToId !== acc.id) {
            transactions.push({
                id: tx.id,
                amount: roundMoney(-tx.amount),
                status: tx.status,
                createdAt: tx.createdAt,
            });
        }
    }

    transactions.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

    return {
        id: acc.id,
        currency: acc.currency,
        balance: roundMoney(balance),
        available: roundMoney(balance - activeHeldOutgoing),
        transactions,
    };
}

export function computeMonthlyStats(
    accounts: AccountWithTx[],
): MonthlyStatModel[] {


    const userAccountIds = new Set(accounts.map((a) => a.id));
    const seenTxIds = new Set<number>();
    const statsMap = new Map<
        string,
        { month: string; currency: string; income: number; expense: number; count: number }
    >();

    const addEntry = (
        tx: TxRecord,
        currency: string,
        direction: 'INCOMING' | 'OUTGOING',
    ) => {
        const month = tx.createdAt.toISOString().slice(0, 7);
        const key = `${month}|${currency}`;
        let entry = statsMap.get(key);
        if (!entry) {
            entry = { month, currency, income: 0, expense: 0, count: 0 };
            statsMap.set(key, entry);
        }

        if (direction === 'INCOMING') {
            if (tx.parentId !== null) {
                entry.expense -= tx.amount;
            } else {
                entry.income += tx.amount;
            }
        } else {
            entry.expense += tx.amount;
        }
        entry.count += 1;
    };

    for (const acc of accounts) {
        for (const tx of acc.incoming) {
            if (
                tx.status === 'COMPLETED' &&
                !seenTxIds.has(tx.id) &&
                !(tx.accountFromId && userAccountIds.has(tx.accountFromId))
            ) {
                seenTxIds.add(tx.id);
                addEntry(tx, acc.currency, 'INCOMING');
            }
        }

        for (const tx of acc.outgoing) {
            if (
                tx.status === 'COMPLETED' &&
                !seenTxIds.has(tx.id) &&
                !(tx.accountToId && userAccountIds.has(tx.accountToId))
            ) {
                seenTxIds.add(tx.id);
                addEntry(tx, acc.currency, 'OUTGOING');
            }
        }
    }

    return Array.from(statsMap.values())
        .map((s) => ({
            month: s.month,
            currency: s.currency,
            income: roundMoney(s.income),
            expense: roundMoney(s.expense),
            count: s.count,
        }))
        .sort((a, b) =>
            a.month === b.month
                ? a.currency.localeCompare(b.currency)
                : a.month.localeCompare(b.month),
        );
}
