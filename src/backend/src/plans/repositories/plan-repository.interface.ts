export const PLAN_REPOSITORY = Symbol('PLAN_REPOSITORY');

export interface PlanRecord {
  id: string;
  name: string;
  price: number;
  maxMembers: number;
  maxBoards: number;
}

export interface IPlanRepository {
  findActivePlans(): Promise<PlanRecord[]>;
}
