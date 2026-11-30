import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: nodemailer.Transporter;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('MAIL_HOST') ?? 'smtp.gmail.com';
    const port = Number(this.configService.get<string>('MAIL_PORT') ?? 465);
    const secure =
      this.configService.get<string>('MAIL_SECURE') !== undefined
        ? this.configService.get<string>('MAIL_SECURE') === 'true'
        : port === 465;
    const user = this.configService.get<string>('MAIL_USER');
    const pass = this.configService.get<string>('MAIL_PASS');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user && pass ? { user, pass } : undefined,
    });
  }

  async sendVerificationCode(to: string, code: string): Promise<void> {
    const from =
      this.configService.get<string>('MAIL_FROM') ??
      this.configService.get<string>('MAIL_USER') ??
      'no-reply@example.com';

    try {
      await this.transporter.sendMail({
        from,
        to,
        subject: 'Código de verificación de correo',
        text: `Tu código de verificación es: ${code}\n\nEste código expira en 15 minutos.`,
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.5;">
            <h2>Verifica tu correo electrónico</h2>
            <p>Usa el siguiente código de 6 dígitos para confirmar tu cuenta:</p>
            <p style="font-size: 28px; font-weight: bold; letter-spacing: 6px; margin: 16px 0;">
              ${code}
            </p>
            <p><small>Este código expira en 15 minutos. Si no solicitaste este código, ignora el mensaje.</small></p>
          </div>
        `,
      });
    } catch (error) {
      this.logger.error(`Error enviando código a ${to}`, error);
      throw new InternalServerErrorException(
        'No se pudo enviar el código de verificación.',
      );
    }
  }
}