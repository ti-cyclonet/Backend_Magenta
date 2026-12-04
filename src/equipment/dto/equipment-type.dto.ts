import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested,
} from 'class-validator';
import { CHECKLIST_TYPES, FIELD_TYPES } from '../equipment-template';

const KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

export class FieldDefDto {
  @Matches(KEY, { message: 'key: letras y números, empezando por letra' })
  key: string;

  @IsString() @MinLength(1) @MaxLength(80)
  label: string;

  @IsIn(FIELD_TYPES)
  type: (typeof FIELD_TYPES)[number];

  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true })
  options?: string[];

  @IsOptional() @IsString() @MaxLength(20)
  unit?: string;
}

export class ChecklistItemDto {
  @Matches(KEY, { message: 'key: letras y números, empezando por letra' })
  key: string;

  @IsString() @MinLength(1) @MaxLength(120)
  label: string;

  @IsIn(CHECKLIST_TYPES)
  type: (typeof CHECKLIST_TYPES)[number];

  @IsOptional() @IsBoolean()
  required?: boolean;

  @IsOptional() @IsString() @MaxLength(20)
  unit?: string;
}

export class CreateEquipmentTypeDto {
  @IsString() @MinLength(2) @MaxLength(80)
  name: string;

  @IsOptional() @IsString() @MaxLength(40)
  icon?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => FieldDefDto)
  fields?: FieldDefDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => ChecklistItemDto)
  checklist?: ChecklistItemDto[];
}

export class UpdateEquipmentTypeDto extends PartialType(CreateEquipmentTypeDto) {}
