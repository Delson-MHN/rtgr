import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'Le nom ne doit pas dépasser 100 caractères' })
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'La bio ne doit pas dépasser 500 caractères' })
  bio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'La ville ne doit pas dépasser 100 caractères' })
  city?: string;
}
