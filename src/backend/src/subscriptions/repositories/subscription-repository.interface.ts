export const SUBSCRIPTION_REPOSITORY = Symbol('SUBSCRIPTION_REPOSITORY',);

export interface SubscriptionRecord {
  workspaceId: string;
  planId: string;
  status: string;
}

export interface ISubscriptionRepository {
  findMembershipRole(
    workspaceId: string,
    userId: string,
  ): Promise<string | null>;

  findLatestByWorkspaceId(
    workspaceId: string,
  ): Promise<SubscriptionRecord | null>;
}
