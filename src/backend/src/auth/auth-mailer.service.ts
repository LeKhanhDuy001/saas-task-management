import { Injectable } from '@nestjs/common';
import {
  SendEmailCommand,
  SESv2Client,
} from '@aws-sdk/client-sesv2';
import {
  createTransport,
  type Transporter,
} from 'nodemailer';

@Injectable()
export class AuthMailerService {
  private readonly sesClient: SESv2Client | null;
  private readonly smtpTransport: Transporter | null;

  constructor() {
    const gmailUser = process.env.GMAIL_USER;
    const gmailAppPassword = process.env.GMAIL_APP_PASSWORD;
    const sesFromEmail = process.env.SES_FROM_EMAIL;
    const isLocal = ['development', 'test'].includes(
      process.env.NODE_ENV ?? '',
    );

    if (gmailUser && gmailAppPassword) {
      this.smtpTransport = createTransport({
        host: process.env.GMAIL_SMTP_HOST ?? 'smtp.gmail.com',
        port: Number(process.env.GMAIL_SMTP_PORT ?? 465),
        secure: (process.env.GMAIL_SMTP_SECURE ?? 'true') === 'true',
        auth: {
          user: gmailUser,
          pass: gmailAppPassword,
        },
      });
      this.sesClient = null;
    } else if (gmailUser || gmailAppPassword) {
      throw new Error(
        'GMAIL_USER and GMAIL_APP_PASSWORD must both be configured',
      );
    } else if (sesFromEmail) {
      this.smtpTransport = null;
      this.sesClient = new SESv2Client({
        region: process.env.AWS_REGION ?? 'ap-southeast-1',
      });
    } else if (isLocal) {
      this.smtpTransport = null;
      this.sesClient = null;
    } else {
      throw new Error(
        'Configure GMAIL_USER/GMAIL_APP_PASSWORD or SES_FROM_EMAIL for production email',
      );
    }
  }

  // BR03-BR04: local verification links are one-time and expire after 24 hours.
  async sendVerification(email: string, token: string): Promise<void> {
    const url = new URL('/verify-email', this.webUrl());
    url.searchParams.set('token', token);
    const subject = 'Verify your Taskflow email';
    const text = `Verify your Taskflow email with this link:\n${url.toString()}\n\nThe link expires in 24 hours.`;
    const html = verificationHtml(url.toString());

    await this.sendEmail(email, subject, text, html);
  }

  // BR06: local reset links are one-time and expire after one hour.
  async sendPasswordReset(email: string, token: string): Promise<void> {
    const url = new URL('/reset-password', this.webUrl());
    url.searchParams.set('token', token);
    const subject = 'Reset your Taskflow password';
    const text = `Use this link to reset your Taskflow password:\n${url.toString()}\n\nThe link expires in one hour.`;
    const html = passwordResetHtml(url.toString());

    await this.sendEmail(email, subject, text, html);
  }

  // BR15-BR16: only the invited address can redeem this expiring link.
  async sendWorkspaceInvitation(
    email: string,
    workspaceName: string,
    token: string,
  ): Promise<void> {
    const url = new URL('/accept-invitation', this.webUrl());
    url.searchParams.set('token', token);
    const subject = `Invitation to ${workspaceName}`;
    const text = `You have been invited to ${workspaceName}.\nOpen this link to accept the invitation:\n${url.toString()}\n\nThe link expires in seven days.`;
    const html = invitationHtml(workspaceName, url.toString());

    await this.sendEmail(email, subject, text, html);
  }

  private webUrl(): string {
    return process.env.APP_WEB_URL ?? 'http://localhost:5173';
  }

  private async sendEmail(
    toEmail: string,
    subject: string,
    text: string,
    html: string,
  ): Promise<void> {
    if (this.smtpTransport) {
      const fromEmail =
        process.env.MAIL_FROM ?? process.env.GMAIL_USER;
      if (!fromEmail) {
        throw new Error('MAIL_FROM or GMAIL_USER is not configured');
      }
      const fromName = process.env.MAIL_FROM_NAME ?? 'Taskflow';
      await this.smtpTransport.sendMail({
        from: `${fromName} <${fromEmail}>`,
        to: toEmail,
        subject,
        text,
        html,
      });
      return;
    }

    if (this.sesClient) {
      await this.sendSesEmail(toEmail, subject, text, html);
      return;
    }

    console.info(`[email:mock] ${subject} for ${toEmail}: ${text}`);
  }

  private async sendSesEmail(
    toEmail: string,
    subject: string,
    text: string,
    html: string,
  ): Promise<void> {
    if (!this.sesClient) {
      throw new Error('SES email client is not configured');
    }

    const fromEmail = process.env.SES_FROM_EMAIL;
    if (!fromEmail) {
      throw new Error('SES_FROM_EMAIL is not configured');
    }

    const fromName = process.env.SES_FROM_NAME ?? 'Taskflow';
    const replyTo = process.env.SES_REPLY_TO_EMAIL;
    const configurationSetName = process.env.SES_CONFIGURATION_SET;

    await this.sesClient.send(
      new SendEmailCommand({
        FromEmailAddress: `${fromName} <${fromEmail}>`,
        Destination: { ToAddresses: [toEmail] },
        ReplyToAddresses: replyTo ? [replyTo] : undefined,
        ConfigurationSetName: configurationSetName || undefined,
        Content: {
          Simple: {
            Subject: {
              Data: subject,
              Charset: 'UTF-8',
            },
            Body: {
              Text: {
                Data: text,
                Charset: 'UTF-8',
              },
              Html: {
                Data: html,
                Charset: 'UTF-8',
              },
            },
          },
        },
      }),
    );
  }
}

export function verificationHtml(verificationUrl: string): string {
  const safeUrl = escapeHtml(verificationUrl);
  return `
<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f6fa;font-family:Arial,sans-serif;color:#30354a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td>
            <h1 style="margin:0 0 16px;font-size:24px;color:#24283c;">Verify your email</h1>
            <p style="margin:0 0 24px;line-height:1.6;color:#686d80;">Confirm your Taskflow email address by opening the button below.</p>
            <p style="margin:0 0 28px;"><a href="${safeUrl}" style="display:inline-block;padding:13px 22px;border-radius:7px;background:#5e59d7;color:#ffffff;text-decoration:none;font-weight:bold;">Verify my email</a></p>
            <p style="margin:0;line-height:1.6;color:#686d80;">This link expires in 24 hours and can only be used once.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

export function passwordResetHtml(resetUrl: string): string {
  const safeUrl = escapeHtml(resetUrl);
  return `
<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f6fa;font-family:Arial,sans-serif;color:#30354a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
            <tr><td>
              <h1 style="margin:0 0 16px;font-size:24px;color:#24283c;">Reset your password</h1>
              <p style="margin:0 0 24px;line-height:1.6;color:#686d80;">We received a request to reset your Taskflow password. Use the button below to choose a new password.</p>
              <p style="margin:0 0 28px;">
                <a href="${safeUrl}" style="display:inline-block;padding:13px 22px;border-radius:7px;background:#5e59d7;color:#ffffff;text-decoration:none;font-weight:bold;">Reset my password</a>
              </p>
              <p style="margin:0 0 12px;line-height:1.6;color:#686d80;">This link expires in one hour and can only be used once.</p>
              <p style="margin:0;line-height:1.6;color:#686d80;">If you did not request a password reset, you can ignore this email.</p>
            </td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function invitationHtml(
  workspaceName: string,
  invitationUrl: string,
): string {
  const safeName = escapeHtml(workspaceName);
  const safeUrl = escapeHtml(invitationUrl);
  return `
<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f6fa;font-family:Arial,sans-serif;color:#30354a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
          <tr><td>
            <h1 style="margin:0 0 16px;font-size:24px;color:#24283c;">Workspace invitation</h1>
            <p style="margin:0 0 24px;line-height:1.6;color:#686d80;">You have been invited to join <strong>${safeName}</strong> on Taskflow.</p>
            <p style="margin:0 0 28px;"><a href="${safeUrl}" style="display:inline-block;padding:13px 22px;border-radius:7px;background:#5e59d7;color:#ffffff;text-decoration:none;font-weight:bold;">Accept invitation</a></p>
            <p style="margin:0;line-height:1.6;color:#686d80;">This link expires in seven days and can only be used once.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}
