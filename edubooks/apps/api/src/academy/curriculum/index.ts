import type { SeedCourse } from './types';
import { c01 } from './c01-foundations';
import { c02 } from './c02-behaviour';
import { c03 } from './c03-planning';
import { c04 } from './c04-assessment';
import { c05 } from './c05-safeguarding';
import { c06 } from './c06-inclusion';
import { c07 } from './c07-early-years';
import { c08 } from './c08-literacy';
import { c09 } from './c09-additional-needs';
import { c10 } from './c10-digital';
import { c11 } from './c11-wellbeing-parents';
import { c12 } from './c12-instructional-leadership';
import { c13 } from './c13-leading-teams';
import { c14 } from './c14-school-improvement';
import { c15 } from './c15-strategic-leadership';

/** The built-in library, in the order it is shown. */
export const CURRICULUM: SeedCourse[] = [c01, c02, c03, c04, c05, c06, c07, c08, c09, c10, c11, c12, c13, c14, c15];
export * from './types';
