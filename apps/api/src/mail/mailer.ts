import type { Logger } from '../utils/logger';

/**
 * Sending e-mail (password reset, address confirmation). Services depend on this small interface, so tests keep
 * the messages in memory and the real transport is only used by the running server.
 */
export interface MailMessage {
  to: string;
  subject: string;
  /** Plain text. Every message has it, so mail readers that do not show HTML still show the link. */
  text: string;
  html?: string;
}

export interface Mailer {
  /** Resolves when the mail was handed to the server, rejects if it was not. */
  send(message: MailMessage): Promise<void>;
}

/** Keeps messages in a list. For tests. */
export function createOutboxMailer(): Mailer & { sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    sent,
    send: async (message) => {
      sent.push({ ...message });
    },
  };
}

/**
 * Used when no mail server is set up. Nothing is sent. The log says that a message was dropped, and to whom, but
 * not what it said: a reset link in a production log would be a credential.
 */
export function createLogMailer(logger: Logger, options: { logBody?: boolean } = {}): Mailer {
  return {
    send: async (message) => {
      logger.warn(
        {
          to: message.to,
          subject: message.subject,
          ...(options.logBody === true && { text: message.text }),
        },
        'No mail server is set up (SMTP_URL), so this message was not sent',
      );
    },
  };
}

interface Transport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<unknown>;
}

/** SMTP through nodemailer. `url` looks like `smtp://user:pass@host:587` or `smtps://host:465`. */
export function createSmtpMailer(url: string, from: string): Mailer {
  let transport: Promise<Transport> | undefined;
  const open = (): Promise<Transport> => {
    // The module name is held in a variable so that the build leaves nodemailer to be loaded at run time, the same
    // as every other dependency.
    const name = 'nodemailer';
    transport ??= import(name).then((module: unknown) => {
      const lib = ((module as { default?: unknown }).default ?? module) as {
        createTransport(url: string): Transport;
      };
      return lib.createTransport(url);
    });
    return transport;
  };
  return {
    send: async (message) => {
      const t = await open();
      await t.sendMail({ from, ...message });
    },
  };
}
