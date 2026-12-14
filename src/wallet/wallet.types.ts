import {
    Field,
    Float,
    GraphQLISODateTime,
    InputType,
    Int,
    ObjectType,
} from '@nestjs/graphql';

@ObjectType()
export class TransactionModel {
    @Field(() => Int)
    id!: number;

    @Field(() => Float)
    amount!: number;

    @Field()
    status!: string;

    @Field(() => GraphQLISODateTime)
    createdAt!: Date;
}

@ObjectType()
export class AccountModel {
    @Field(() => Int)
    id!: number;

    @Field()
    currency!: string;

    @Field(() => Float)
    balance!: number;

    @Field(() => Float)
    available!: number;

    @Field(() => [TransactionModel])
    transactions!: TransactionModel[];
}

@ObjectType()
export class MonthlyStatModel {
    @Field()
    month!: string;

    @Field()
    currency!: string;

    @Field(() => Float)
    income!: number;

    @Field(() => Float)
    expense!: number;

    @Field(() => Int)
    count!: number;
}

@ObjectType()
export class UserWalletModel {
    @Field(() => Int)
    id!: number;

    @Field()
    name!: string;

    @Field(() => [AccountModel])
    accounts!: AccountModel[];

    @Field(() => [MonthlyStatModel])
    monthlyStats!: MonthlyStatModel[];
}

@InputType()
export class DepositInput {
    @Field(() => Int)
    accountId!: number;

    @Field(() => Float)
    amount!: number;
}

@InputType()
export class WithdrawInput {
    @Field(() => Int)
    accountId!: number;

    @Field(() => Float)
    amount!: number;
}

@InputType()
export class TransferInput {
    @Field(() => Int)
    fromAccountId!: number;

    @Field(() => Int)
    toAccountId!: number;

    @Field(() => Float)
    amount!: number;
}
