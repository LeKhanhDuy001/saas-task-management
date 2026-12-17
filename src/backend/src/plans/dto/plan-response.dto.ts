export class PlanResponseDto {
  id!: string;
  name!: string;
  price!: number;
  currency!: string;
  maxMembers!: number;
  maxBoards!: number;
}

export class PlansResponseDto {
  items!: PlanResponseDto[];
}