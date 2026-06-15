import { Injectable, Logger } from '@nestjs/common';

// Mapping of phone prefixes to operators
const OPERATOR_MAP: Record<string, string> = {
  // Togo (+228)
  '+22890': 'TOGOCOM', '+22891': 'TOGOCOM', '+22892': 'TOGOCOM', '+22893': 'TOGOCOM',
  '+22870': 'MOOV_TG', '+22871': 'MOOV_TG', '+22879': 'MOOV_TG',
  // Bénin (+229)
  '+22990': 'MTN_BJ', '+22991': 'MTN_BJ', '+22996': 'MOOV_BJ', '+22997': 'MOOV_BJ',
  // Burkina Faso (+226)
  '+22670': 'ORANGE_BF', '+22671': 'ORANGE_BF', '+22676': 'MOOV_BF', '+22677': 'MOOV_BF',
  // Côte d'Ivoire (+225)
  '+22507': 'ORANGE_CI', '+22505': 'MTN_CI', '+22501': 'MOOV_CI',
  // Ghana (+233)
  '+23320': 'VODAFONE_GH', '+23324': 'MTN_GH', '+23325': 'MTN_GH',
  // Sénégal (+221)
  '+22170': 'ORANGE_SN', '+22176': 'ORANGE_SN', '+22177': 'ORANGE_SN',
  // Niger (+227)
  '+22790': 'AIRTEL_NE', '+22796': 'MOOV_NE',
};

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);
  private readonly isSimulation: boolean;

  constructor() {
    this.isSimulation = process.env.SMS_SIMULATION === 'true';
  }

  /**
   * Detect the operator from the phone number prefix
   */
  detectOperator(phoneNumber: string): string {
    // Try matching with 6-char prefix first, then 5-char
    const prefix6 = phoneNumber.substring(0, 6);
    const prefix5 = phoneNumber.substring(0, 5);
    return OPERATOR_MAP[prefix6] || OPERATOR_MAP[prefix5] || 'UNKNOWN';
  }

  /**
   * Send OTP via SMS
   * In simulation mode: logs the OTP to the console
   * In production: routes to the appropriate SMS gateway (TMoney/Flooz)
   */
  async sendOtp(phoneNumber: string, otpCode: string): Promise<boolean> {
    const operator = this.detectOperator(phoneNumber);

    if (this.isSimulation) {
      this.logger.warn(`══════════════════════════════════════════════`);
      this.logger.warn(`📱 SMS SIMULATION MODE`);
      this.logger.warn(`──────────────────────────────────────────────`);
      this.logger.warn(`📞 Numéro    : ${phoneNumber}`);
      this.logger.warn(`🔑 Code OTP  : ${otpCode}`);
      this.logger.warn(`📡 Opérateur : ${operator}`);
      this.logger.warn(`══════════════════════════════════════════════`);
      return true;
    }

    // Production: route to the appropriate SMS API
    try {
      if (operator.startsWith('TOGOCOM')) {
        return await this.sendViaTogocom(phoneNumber, otpCode);
      } else if (operator.startsWith('MOOV')) {
        return await this.sendViaMoov(phoneNumber, otpCode);
      } else {
        // Fallback: try Togocom API
        this.logger.warn(`Unknown operator for ${phoneNumber}, falling back to Togocom`);
        return await this.sendViaTogocom(phoneNumber, otpCode);
      }
    } catch (error) {
      this.logger.error(`Failed to send SMS to ${phoneNumber}:`, error);
      return false;
    }
  }

  /**
   * Send SMS via Togocom (TMoney) API
   * TODO: Replace with actual Togocom SMS API integration
   */
  private async sendViaTogocom(phoneNumber: string, otpCode: string): Promise<boolean> {
    this.logger.log(`Sending OTP via Togocom (TMoney) to ${phoneNumber}`);
    // TODO: Implement actual Togocom API call
    // const response = await fetch('https://api.togocom.tg/sms/send', { ... });
    return true;
  }

  /**
   * Send SMS via Moov (Flooz) API
   * TODO: Replace with actual Moov SMS API integration
   */
  private async sendViaMoov(phoneNumber: string, otpCode: string): Promise<boolean> {
    this.logger.log(`Sending OTP via Moov (Flooz) to ${phoneNumber}`);
    // TODO: Implement actual Moov API call
    // const response = await fetch('https://api.moov.tg/sms/send', { ... });
    return true;
  }
}
