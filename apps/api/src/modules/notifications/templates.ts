/** Default email templates (PRD §40). Seeded into notification_templates; editable by admins. */
export interface TemplateDef {
  code: string;
  name: string;
  subject: string;
  bodyText: string;
  variables: string[];
  isSystem: boolean; // security-critical templates cannot be disabled
}

const sig = '\n\n— {{siteName}} Team\n{{supportEmail}}';

export const DEFAULT_TEMPLATES: TemplateDef[] = [
  {
    code: 'REGISTRATION_WELCOME_SETUP',
    name: 'Registration – welcome & password setup',
    subject: 'Welcome to {{siteName}} – set your password',
    bodyText: 'Hi {{firstName}},\n\nThanks for registering with {{siteName}}. To activate your account, set your password using the link below:\n\n{{setupUrl}}\n\nThis link expires in {{expiresHours}} hours and can be used only once. If you did not register, you can ignore this email.' + sig,
    variables: ['firstName', 'setupUrl', 'expiresHours', 'siteName', 'supportEmail'],
    isSystem: true,
  },
  {
    code: 'PASSWORD_SETUP',
    name: 'Password setup link',
    subject: 'Set your {{siteName}} password',
    bodyText: 'Hi {{firstName}},\n\nUse the link below to set your password and activate your account:\n\n{{setupUrl}}\n\nThis link expires in {{expiresHours}} hours and can be used only once.' + sig,
    variables: ['firstName', 'setupUrl', 'expiresHours', 'siteName', 'supportEmail'],
    isSystem: true,
  },
  {
    code: 'PASSWORD_RESET',
    name: 'Password reset link',
    subject: 'Reset your {{siteName}} password',
    bodyText: 'Hi {{firstName}},\n\nWe received a request to reset your password. Use the link below to choose a new one:\n\n{{resetUrl}}\n\nThis link expires in {{expiresMinutes}} minutes and can be used only once. If you did not request this, you can ignore this email – your password will not change.' + sig,
    variables: ['firstName', 'resetUrl', 'expiresMinutes', 'siteName', 'supportEmail'],
    isSystem: true,
  },
  {
    code: 'PASSWORD_CHANGED',
    name: 'Password changed confirmation',
    subject: 'Your {{siteName}} password was changed',
    bodyText: 'Hi {{firstName}},\n\nThe password for your account was changed on {{time}}. If this was not you, reset your password immediately and contact {{supportEmail}}.' + sig,
    variables: ['firstName', 'time', 'siteName', 'supportEmail'],
    isSystem: true,
  },
  {
    code: 'RESULT_PUBLISHED',
    name: 'Result published',
    subject: 'Your result for {{examName}} is available',
    bodyText: 'Hi {{firstName}},\n\nYour result for {{examName}} has been published. View your detailed performance here:\n\n{{resultUrl}}' + sig,
    variables: ['firstName', 'examName', 'resultUrl', 'siteName', 'supportEmail'],
    isSystem: false,
  },
  {
    code: 'CERTIFICATE_AVAILABLE',
    name: 'Certificate available',
    subject: 'Your certificate for {{examName}} is ready',
    bodyText: 'Hi {{firstName}},\n\nCongratulations! Your certificate {{certificateNo}} for {{examName}} is ready.\n\nDownload: {{downloadUrl}}\nVerify: {{verifyUrl}}' + sig,
    variables: ['firstName', 'examName', 'certificateNo', 'downloadUrl', 'verifyUrl', 'siteName', 'supportEmail'],
    isSystem: false,
  },
  {
    code: 'EXAM_ANNOUNCEMENT',
    name: 'Exam announcement',
    subject: '{{subject}}',
    bodyText: 'Hi {{firstName}},\n\nAn update about {{examName}}:\n\n{{message}}' + sig,
    variables: ['firstName', 'examName', 'subject', 'message', 'siteName', 'supportEmail'],
    isSystem: false,
  },
  {
    code: 'PAYMENT_SUCCESS',
    name: 'Payment success / exam purchased',
    subject: 'Payment received – {{examName}}',
    bodyText: 'Hi {{firstName}},\n\nThank you for your purchase. We received {{amount}} for order {{orderNo}}. You can now attempt {{examName}}.\n\nInvoice: {{invoiceUrl}}' + sig,
    variables: ['firstName', 'examName', 'orderNo', 'amount', 'invoiceUrl', 'siteName', 'supportEmail'],
    isSystem: false,
  },
  {
    code: 'PAYMENT_FAILED',
    name: 'Payment failed',
    subject: 'Payment failed – {{examName}}',
    bodyText: 'Hi {{firstName}},\n\nYour payment for {{examName}} (order {{orderNo}}) could not be completed. No money has been deducted for this attempt. You can try again here:\n\n{{retryUrl}}' + sig,
    variables: ['firstName', 'examName', 'orderNo', 'retryUrl', 'siteName', 'supportEmail'],
    isSystem: false,
  },
  {
    code: 'REFUND_PROCESSED',
    name: 'Refund processed',
    subject: 'Refund processed for order {{orderNo}}',
    bodyText: 'Hi {{firstName}},\n\nA refund of {{amount}} for order {{orderNo}} ({{examName}}) has been processed. It may take 5–7 business days to reflect in your account.' + sig,
    variables: ['firstName', 'examName', 'orderNo', 'amount', 'siteName', 'supportEmail'],
    isSystem: false,
  },
];
