import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf
} from 'class-validator';

const optional = (_object: unknown, value: unknown) => value !== undefined;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
export class BoxlyListDto {
  @ValidateIf(optional)
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]+(,[a-zA-Z0-9_-]+)*$/)
  @MaxLength(500)
  statut?: string;
  @ValidateIf(optional)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date_debut?: string;
  @ValidateIf(optional)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date_fin?: string;
  @ValidateIf(optional)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  search?: string;
  @ValidateIf(optional)
  @IsInt()
  @Min(1)
  @Max(200)
  per_page?: number;
  // Boxly documents current_page/last_page in its response, but no page request parameter.
  // Do not silently invent one; this route exposes the documented first-page contract only.
}
export class BoxlyCancelDto {
  @ValidateIf(optional)
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  raison?: string;
}
export class BoxlyLabelDto {
  @ValidateIf(optional)
  @IsIn(['pdf', 'image'])
  format?: 'pdf' | 'image';
}
