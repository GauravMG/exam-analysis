import bcrypt from 'bcryptjs';

const COST = process.env.NODE_ENV === 'test' ? 4 : 12;

export const hashPassword = (pw: string) => bcrypt.hash(pw, COST);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);
// Used to equalise timing when the user does not exist
export const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', COST);
