import {
  SendEmailCommand,
  SESv2Client,
} from '@aws-sdk/client-sesv2';
import {
  AuthMailerService,
  passwordResetHtml,
} from './auth-mailer.service.js';

describe('passwordResetHtml', () => {
  it('renders a button linking to the reset page with the token', () => {
    const resetUrl =
      'https://taskflow.example/reset-password?token=a%26b%3Cc';
    const html = passwordResetHtml(resetUrl);

    expect(html).toContain('Reset my password');
    expect(html).toContain(
      'href="https://taskflow.example/reset-password?token=a%26b%3Cc"',
    );
    expect(html).toContain('expires in one hour');
  });

  it('escapes URL characters before rendering the email HTML', () => {
    const html = passwordResetHtml(
      'https://taskflow.example/reset-password?token=<script>',
    );

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('sends a password reset email through SES with a button URL', async () => {
    const previousFrom = process.env.SES_FROM_EMAIL;
    const previousRegion = process.env.AWS_REGION;
    const previousWebUrl = process.env.APP_WEB_URL;
    process.env.SES_FROM_EMAIL = 'sender@example.com';
    process.env.AWS_REGION = 'ap-southeast-1';
    process.env.APP_WEB_URL = 'https://taskflow.example';

    const send = vi
      .spyOn(SESv2Client.prototype, 'send')
      .mockResolvedValue({} as never);

    try {
      await new AuthMailerService().sendPasswordReset(
        'person@example.com',
        'reset-token',
      );

      expect(send).toHaveBeenCalledOnce();
      const command = send.mock.calls[0][0] as SendEmailCommand;
      expect(command.input.Destination?.ToAddresses).toEqual([
        'person@example.com',
      ]);
      expect(command.input.Content?.Simple?.Subject?.Data).toBe(
        'Reset your Taskflow password',
      );
      expect(command.input.Content?.Simple?.Body?.Html?.Data).toContain(
        'https://taskflow.example/reset-password?token=reset-token',
      );
      expect(command.input.Content?.Simple?.Body?.Html?.Data).toContain(
        'Reset my password',
      );
    } finally {
      send.mockRestore();
      if (previousFrom === undefined) delete process.env.SES_FROM_EMAIL;
      else process.env.SES_FROM_EMAIL = previousFrom;
      if (previousRegion === undefined) delete process.env.AWS_REGION;
      else process.env.AWS_REGION = previousRegion;
      if (previousWebUrl === undefined) delete process.env.APP_WEB_URL;
      else process.env.APP_WEB_URL = previousWebUrl;
    }
  });

  it('sends verification and reset emails through Gmail SMTP', async () => {
    const previousUser = process.env.GMAIL_USER;
    const previousPassword = process.env.GMAIL_APP_PASSWORD;
    const previousMailFrom = process.env.MAIL_FROM;
    const previousWebUrl = process.env.APP_WEB_URL;
    process.env.GMAIL_USER = 'taskflow@gmail.com';
    process.env.GMAIL_APP_PASSWORD = 'test-app-password';
    process.env.MAIL_FROM = 'taskflow@gmail.com';
    process.env.APP_WEB_URL = 'https://taskflow.example';

    const sendMail = vi.fn().mockResolvedValue({ messageId: 'test-id' });
    const service = new AuthMailerService();
    Object.assign(service, {
      smtpTransport: { sendMail },
    });

    try {
      await service.sendVerification(
        'person@example.com',
        'verification-token',
      );
      await service.sendPasswordReset(
        'person@example.com',
        'reset-token',
      );

      expect(sendMail).toHaveBeenCalledTimes(2);
      expect(sendMail.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          to: 'person@example.com',
          subject: 'Verify your Taskflow email',
          html: expect.stringContaining(
            'https://taskflow.example/verify-email?token=verification-token',
          ),
        }),
      );
      expect(sendMail.mock.calls[1][0]).toEqual(
        expect.objectContaining({
          to: 'person@example.com',
          subject: 'Reset your Taskflow password',
          html: expect.stringContaining(
            'https://taskflow.example/reset-password?token=reset-token',
          ),
        }),
      );
    } finally {
      if (previousUser === undefined) delete process.env.GMAIL_USER;
      else process.env.GMAIL_USER = previousUser;
      if (previousPassword === undefined) {
        delete process.env.GMAIL_APP_PASSWORD;
      } else {
        process.env.GMAIL_APP_PASSWORD = previousPassword;
      }
      if (previousMailFrom === undefined) delete process.env.MAIL_FROM;
      else process.env.MAIL_FROM = previousMailFrom;
      if (previousWebUrl === undefined) delete process.env.APP_WEB_URL;
      else process.env.APP_WEB_URL = previousWebUrl;
    }
  });

  it('uses the local console adapter when NODE_ENV is development', () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousFrom = process.env.SES_FROM_EMAIL;
    const previousGmailUser = process.env.GMAIL_USER;
    const previousGmailPassword = process.env.GMAIL_APP_PASSWORD;
    process.env.NODE_ENV = 'development';
    delete process.env.SES_FROM_EMAIL;
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;

    try {
      expect(() => new AuthMailerService()).not.toThrow();
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousFrom === undefined) delete process.env.SES_FROM_EMAIL;
      else process.env.SES_FROM_EMAIL = previousFrom;
      if (previousGmailUser === undefined) delete process.env.GMAIL_USER;
      else process.env.GMAIL_USER = previousGmailUser;
      if (previousGmailPassword === undefined) {
        delete process.env.GMAIL_APP_PASSWORD;
      } else {
        process.env.GMAIL_APP_PASSWORD = previousGmailPassword;
      }
    }
  });
});
