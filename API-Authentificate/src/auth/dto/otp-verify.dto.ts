import { IsNotEmpty, IsString, Length, Matches } from 'class-validator';

export class OtpVerifyDto {
  @IsString()
  @IsNotEmpty({ message: 'Le numéro de téléphone est requis' })
  @Matches(/^\+2[0-9]{8,12}$/, {
    message: 'Format de numéro invalide. Utilisez le format international africain (ex: +22890123456)',
  })
  phoneNumber: string;

  @IsString()
  @IsNotEmpty({ message: 'Le code OTP est requis' })
  @Length(6, 6, { message: 'Le code OTP doit contenir exactement 6 chiffres' })
  @Matches(/^[0-9]{6}$/, { message: 'Le code OTP ne doit contenir que des chiffres' })
  otpCode: string;
}
