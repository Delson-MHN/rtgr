import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateEstablishmentDto {
  @IsString()
  @IsNotEmpty({ message: 'Le nom de l\'établissement est requis' })
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsNotEmpty({ message: 'La ville est requise' })
  @MaxLength(100)
  city: string;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsOptional()
  @IsString()
  bannerUrl?: string;

  @IsUUID('4', { message: 'L\'ID de la catégorie doit être un UUID valide' })
  @IsNotEmpty({ message: 'La catégorie est requise' })
  categoryId: string;
}
