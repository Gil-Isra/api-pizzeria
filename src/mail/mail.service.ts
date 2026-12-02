import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly configService: ConfigService) {}

  async sendVerificationCode(to: string, code: string): Promise<void> {
    const apiKey = this.configService.get<string>('BREVO_API_KEY');
    const senderEmail = this.configService.get<string>('MAIL_FROM');
    const senderName =
      this.configService.get<string>('MAIL_FROM_NAME') ?? 'Slice Manager';

    if (!apiKey || !senderEmail) {
      this.logger.error('Faltan variables BREVO_API_KEY o MAIL_FROM');
      throw new InternalServerErrorException(
        'Configuración de correo incompleta en el servidor.',
      );
    }

    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          sender: {
            name: senderName,
            email: senderEmail,
          },
          to: [{ email: to }],
          subject: 'Código de verificación de correo',
          textContent: `Tu código de verificación es: ${code}\n\nEste código expira en 15 minutos.`,
          htmlContent: `
            <div style="font-family: Arial, sans-serif; line-height: 1.5;">
              <h2>Verifica tu correo electrónico</h2>
              <p>Usa el siguiente código de 6 dígitos para confirmar tu cuenta:</p>
              <p style="font-size: 28px; font-weight: bold; letter-spacing: 6px; margin: 16px 0;">
                ${code}
              </p>
              <p><small>Este código expira en 15 minutos. Si no solicitaste este código, ignora el mensaje.</small></p>
            </div>
          `,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        this.logger.error(
          `Error de Brevo (${response.status}) enviando a ${to}: ${errorBody}`,
        );
        throw new Error(`Brevo API error: ${response.status}`);
      }
    } catch (error) {
      this.logger.error(`Error enviando código a ${to}`, error);
      throw new InternalServerErrorException(
        'No se pudo enviar el código de verificación.',
      );
    }
  }
}