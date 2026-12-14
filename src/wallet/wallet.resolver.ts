import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { WalletService } from './wallet.service.js';
import {
    DepositInput,
    TransactionModel,
    TransferInput,
    UserWalletModel,
    WithdrawInput,
} from './wallet.types.js';

@Resolver()
export class WalletResolver {
    constructor(private readonly walletService: WalletService) {}

    @Query(() => UserWalletModel, { nullable: true })
    async user(@Args('name') name: string): Promise<UserWalletModel | null> {
        return this.walletService.getUserWallet(name);
    }

    @Mutation(() => TransactionModel)
    async deposit(
        @Args('input') input: DepositInput,
    ): Promise<TransactionModel> {
        return this.walletService.deposit(input);
    }

    @Mutation(() => TransactionModel)
    async withdraw(
        @Args('input') input: WithdrawInput,
    ): Promise<TransactionModel> {
        return this.walletService.withdraw(input);
    }

    @Mutation(() => TransactionModel)
    async transfer(
        @Args('input') input: TransferInput,
    ): Promise<TransactionModel> {
        return this.walletService.transfer(input);
    }
}
