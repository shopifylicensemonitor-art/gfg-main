/** Where people reach us. Every page takes it from here, so what you read is where it goes. */
export const SUPPORT_EMAIL = 'peakconix@gmail.com';

export const supportLink = (subject?: string) => `mailto:${SUPPORT_EMAIL}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
