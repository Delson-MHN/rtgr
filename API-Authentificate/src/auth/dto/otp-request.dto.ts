import { IsNotEmpty, IsString, Matches } from 'class-validator';

export class OtpRequestDto {
  @IsString()
  @IsNotEmpty({ message: 'Le numéro de téléphone est requis' })
  @Matches(/^\+2[0-9]{8,12}$/, {
    message: 'Format de numéro invalide. Utilisez le format international africain (ex: +22890123456)',
  })
  phoneNumber: string;
}
