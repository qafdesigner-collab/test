import type { SeedCourse } from './types';
import { c01 } from './c01-foundations';
import { c02 } from './c02-behaviour';
import { c03 } from './c03-planning';
import { c04 } from './c04-assessment';
import { c05 } from './c05-safeguarding';
import { c06 } from './c06-inclusion';

/** The built-in library, in the order it is shown. */
export const CURRICULUM: SeedCourse[] = [c01, c02, c03, c04, c05, c06];
export * from './types';
