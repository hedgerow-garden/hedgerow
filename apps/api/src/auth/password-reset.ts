import { RESET_LINK_MS } from '@hedgerow/auth';

/** The web page a reset link opens; `appUrl` is the APP_URL setting. */
export function resetLink(appUrl: string, token: string): string {
  let base = appUrl;
  while (base.endsWith('/')) base = base.slice(0, -1);
  return `${base}/reset-password?token=${token}`;
}

/** The reset email's subject and plain-text body. */
export function resetEmail(link: string): { subject: string; text: string } {
  const minutes = RESET_LINK_MS / 60_000;
  return {
    subject: 'Reset your Hedgerow password',
    text: [
      'Someone asked to reset the password for your Hedgerow account.',
      '',
      `To choose a new password, open this link within ${minutes} minutes:`,
      link,
      '',
      'It works once. If you did not ask for this, ignore this email; your password stays as it is.',
    ].join('\n'),
  };
}
