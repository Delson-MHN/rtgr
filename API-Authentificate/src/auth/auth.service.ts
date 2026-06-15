import { Injectable, UnauthorizedException, BadRequestException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { SmsService } from '../sms/sms.service';
import { OtpRequestDto, OtpVerifyDto } from './dto';
import * as crypto from 'crypto';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  // OTP configuration
  private readonly OTP_LENGTH = 6;
  private readonly OTP_EXPIRY_MINUTES = 10;
  private readonly MAX_ATTEMPTS = 3;
  private readonly COOLDOWN_MINUTES = 60;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly smsService: SmsService,
  ) {}

  /**
   * Generate a random 6-digit OTP
   */
  private generateOtpCode(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
  }

  /**
   * Hash an OTP code using SHA-256
   */
  private hashOtp(code: string): string {
    return crypto.createHash('sha256').update(code).digest('hex');
  }

  /**
   * Request OTP: generates a code, stores it, and sends via SMS
   */
  async requestOtp(dto: OtpRequestDto): Promise<{ message: string; expiresIn: number }> {
    const { phoneNumber } = dto;

    // Check for cooldown: if 3 failed attempts in last hour
    const recentFailedAttempts = await this.prisma.otpVerification.count({
      where: {
        phoneNumber,
        isUsed: false,
        attempts: { gte: this.MAX_ATTEMPTS },
        createdAt: {
          gte: new Date(Date.now() - this.COOLDOWN_MINUTES * 60 * 1000),
        },
      },
    });

    if (recentFailedAttempts > 0) {
      throw new BadRequestException(
        `Trop de tentatives. Veuillez réessayer dans ${this.COOLDOWN_MINUTES} minutes.`,
      );
    }

    // Invalidate previous unused OTPs for this number
    await this.prisma.otpVerification.updateMany({
      where: { phoneNumber, isUsed: false },
      data: { isUsed: true },
    });

    // Generate new OTP
    const otpCode = this.generateOtpCode();
    const codeHash = this.hashOtp(otpCode);
    const expiresAt = new Date(Date.now() + this.OTP_EXPIRY_MINUTES * 60 * 1000);

    // Store OTP in database
    await this.prisma.otpVerification.create({
      data: {
        phoneNumber,
        codeHash,
        expiresAt,
      },
    });

    // Send OTP via SMS (or log in simulation mode)
    const sent = await this.smsService.sendOtp(phoneNumber, otpCode);
    if (!sent) {
      throw new BadRequestException('Échec de l\'envoi du SMS. Veuillez réessayer.');
    }

    this.logger.log(`OTP requested for ${phoneNumber}`);

    return {
      message: `Code OTP envoyé au ${phoneNumber}`,
      expiresIn: this.OTP_EXPIRY_MINUTES * 60, // in seconds
    };
  }

  /**
   * Verify OTP: validates the code and returns JWT tokens
   */
  async verifyOtp(dto: OtpVerifyDto): Promise<{
    accessToken: string;
    user: {
      id: string;
      phoneNumber: string;
      name: string | null;
      isVerified: boolean;
    };
  }> {
    const { phoneNumber, otpCode } = dto;

    // Find the most recent unused OTP for this phone number
    const otpRecord = await this.prisma.otpVerification.findFirst({
      where: {
        phoneNumber,
        isUsed: false,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord) {
      throw new UnauthorizedException('Aucun code OTP en attente pour ce numéro.');
    }

    // Check expiration
    if (new Date() > otpRecord.expiresAt) {
      await this.prisma.otpVerification.update({
        where: { id: otpRecord.id },
        data: { isUsed: true },
      });
      throw new UnauthorizedException('Le code OTP a expiré. Veuillez en demander un nouveau.');
    }

    // Check max attempts
    if (otpRecord.attempts >= this.MAX_ATTEMPTS) {
      await this.prisma.otpVerification.update({
        where: { id: otpRecord.id },
        data: { isUsed: true },
      });
      throw new BadRequestException(
        `Trop de tentatives. Veuillez demander un nouveau code OTP.`,
      );
    }

    // Verify the code
    const codeHash = this.hashOtp(otpCode);
    if (codeHash !== otpRecord.codeHash) {
      // Increment attempts
      await this.prisma.otpVerification.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });

      const remaining = this.MAX_ATTEMPTS - otpRecord.attempts - 1;
      throw new UnauthorizedException(
        `Code OTP incorrect. ${remaining} tentative(s) restante(s).`,
      );
    }

    // Mark OTP as used
    await this.prisma.otpVerification.update({
      where: { id: otpRecord.id },
      data: { isUsed: true },
    });

    // Find or create user
    let user = await this.prisma.user.findUnique({
      where: { phoneNumber },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          phoneNumber,
          isVerified: true,
        },
      });
      this.logger.log(`New user created: ${user.id}`);
    } else if (!user.isVerified) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { isVerified: true },
      });
    }

    // Generate JWT token (valid 1 day)
    const payload = { sub: user.id, phone: user.phoneNumber };
    const accessToken = this.jwtService.sign(payload);

    this.logger.log(`User ${user.id} authenticated successfully`);

    return {
      accessToken,
      user: {
        id: user.id,
        phoneNumber: user.phoneNumber,
        name: user.name,
        isVerified: user.isVerified,
      },
    };
  }
}
