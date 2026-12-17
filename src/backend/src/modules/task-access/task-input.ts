import { BadRequestException } from '@nestjs/common';

export function taskText(value: unknown, field: string, max = 255): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new BadRequestException(`Invalid ${field}`);
  }
  return value.trim();
}

export function optionalText(value: unknown, field: string) {
  if (value === undefined || value === null) return value;
  return taskText(value, field, 10000);
}

export function optionalDate(value: unknown, field: string) {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new BadRequestException(`Invalid ${field}`);
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new BadRequestException(`Invalid ${field}`);
  return date;
}

export function taskPosition(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value >= 1e12) {
    throw new BadRequestException('Invalid position');
  }
  return value;
}

export function taskFlag(value: unknown, field: string) {
  if (typeof value !== 'boolean') throw new BadRequestException(`Invalid ${field}`);
  return value;
}

export function taskPage(value: string | undefined, fallback: number, max: number) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > max) {
    throw new BadRequestException('Invalid pagination');
  }
  return number;
}
