import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { admin, emailOTP } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import * as schema from '../db/schema';
import { RESET_MINUTES, resetCodeEmail, sendEmail } from './email';
import { ac, roles } from './permissions';

const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter(Boolean)
  .map((host) => `https://${host}`);
// Endereços públicos fixos: o domínio próprio e o alias .vercel.app continuam aceitos lado a lado.
const productionOrigins = ['https://gestaotransportece.com.br', 'https://www.gestaotransportece.com.br', 'https://controle-de-transporte-one.vercel.app'];

export const auth = betterAuth({
  appName: 'Controle de Transporte',
  baseURL: process.env.BETTER_AUTH_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
  trustedOrigins: ['http://127.0.0.1:3000', 'http://localhost:3000', ...productionOrigins, ...vercelOrigins],
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
  },
  user: {
    additionalFields: {
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
      organizationId: { type: 'string', required: false, input: false },
    },
  },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  // O código por e-mail serve só para redefinir a senha; as outras rotas do plugin (entrar, verificar, trocar e-mail) ficam fechadas.
  disabledPaths: [
    '/sign-in/email-otp', '/forget-password/email-otp', '/email-otp/send-verification-otp', '/email-otp/check-verification-otp',
    '/email-otp/verify-email', '/email-otp/request-email-change', '/email-otp/change-email',
  ],
  plugins: [
    admin({ ac, roles, defaultRole: 'attendant', adminRoles: ['master'] }),
    emailOTP({
      otpLength: 6,
      expiresIn: RESET_MINUTES * 60,
      allowedAttempts: 3,
      storeOTP: 'hashed',
      disableSignUp: true,
      sendVerificationOTP: async ({ email, otp, type }) => {
        if (type !== 'forget-password') return;
        const [person] = await db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.email, email));
        if (person) await sendEmail({ to: email, ...resetCodeEmail(person.name, otp) });
      },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
