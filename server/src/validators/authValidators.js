const { z, password } = require('./common');

const login = z.object({
  identifier: z.string().trim().min(1, 'Enter your registration number or username.').max(160),
  password: z.string().min(1, 'Enter your password.').max(100),
});

const changePassword = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.').max(100),
    newPassword: password,
  })
  .refine((d) => d.currentPassword !== d.newPassword, {
    message: 'Your new password must be different from the current one.',
    path: ['newPassword'],
  });

const forgotPassword = z.object({
  identifier: z.string().trim().min(1, 'Enter your registration number or email address.').max(160),
});

const resetPassword = z.object({
  token: z.string().min(20, 'This reset link is not valid.').max(200),
  password,
});

module.exports = { login, changePassword, forgotPassword, resetPassword };
