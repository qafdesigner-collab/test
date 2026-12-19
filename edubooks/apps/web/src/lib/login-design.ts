/** The sign-in page design (Super admin → Branding → Login page). The server checks every field (login-design.ts). */
export type BlockType = 'logo' | 'heading' | 'text' | 'image' | 'video' | 'highlights' | 'button' | 'contact' | 'install' | 'register' | 'spacer' | 'form';
export type Zone = 'side' | 'main';
export interface Bg { type: 'brand' | 'color' | 'gradient' | 'image' | 'video' | 'white'; color?: string; color2?: string; image?: string; video?: string; dim?: number; angle?: number; loop?: boolean }
export interface Block { id: string; type: BlockType; zone: Zone; props: Record<string, any> }
export interface Card { style: 'plain' | 'white' | 'glass'; radius: number; width: 'sm' | 'md' | 'lg'; button?: string }
/** The phone design: one panel only (no left / right sides) — a background and one column of parts. */
export interface MobileDesign { page: Bg; card: Card; blocks: Block[] }
export interface LoginDesign {
  v?: number; layout: 'split-left' | 'split-right' | 'center' | 'full';
  page: Bg; side: Bg; card: Card;
  sideOnPhone: boolean; sideAlign: 'top' | 'center' | 'spread'; blocks: Block[];
  /** its own design for phones; without it, phones get one made from the computer design */
  mobile?: MobileDesign | null;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/** The standard sign-in page, as a design: what the page looked like before it could be designed. */
export const DEFAULT_DESIGN: LoginDesign = {
  v: 1, layout: 'split-left', page: { type: 'white' }, side: { type: 'brand' },
  card: { style: 'plain', radius: 16, width: 'sm' }, sideOnPhone: false, sideAlign: 'spread',
  blocks: [
    { id: 'logo', type: 'logo', zone: 'side', props: { size: 'md', showName: true, plate: true, align: 'left' } },
    { id: 'head', type: 'heading', zone: 'side', props: { text: '{tagline}', size: '2xl', align: 'left' } },
    { id: 'desc', type: 'text', zone: 'side', props: { text: 'Complete book packages, school licences, and a joyful digital classroom for teachers, children and parents.', size: 'md', align: 'left' } },
    { id: 'cont', type: 'contact', zone: 'side', props: { align: 'left' } },
    { id: 'hl', type: 'highlights', zone: 'side', props: { items: ['Multi-school · secure · AI-assisted'], icon: '🏫', align: 'left' } },
    { id: 'form', type: 'form', zone: 'main', props: {} },
    { id: 'reg', type: 'register', zone: 'main', props: {} },
    { id: 'inst', type: 'install', zone: 'main', props: { align: 'center' } },
  ],
  mobile: {
    page: { type: 'white' }, card: { style: 'plain', radius: 16, width: 'sm' },
    blocks: [
      { id: 'form', type: 'form', zone: 'main', props: {} },
      { id: 'reg', type: 'register', zone: 'main', props: {} },
      { id: 'inst', type: 'install', zone: 'main', props: { align: 'center' } },
      { id: 'cont', type: 'contact', zone: 'main', props: { align: 'left' } },
    ],
  },
};

/**
 * A phone design made from the computer design. withSide: the side panel's background and parts come too (one
 * column: the side panel's parts first, then the form column's); otherwise only the form column and the contact details.
 */
export function deriveMobile(d: LoginDesign, withSide = d.sideOnPhone): MobileDesign {
  const split = d.layout === 'split-left' || d.layout === 'split-right';
  const blocks = (withSide ? [...d.blocks.filter((b) => b.zone === 'side'), ...d.blocks.filter((b) => b.zone === 'main')]
    : [...d.blocks.filter((b) => b.zone === 'main'), ...d.blocks.filter((b) => b.zone === 'side' && b.type === 'contact')]).map((b) => ({ ...b, zone: 'main' as Zone, props: { ...b.props } }));
  const page: Bg = withSide && split ? { ...d.side } : d.layout === 'full' && d.page.type === 'white' ? { type: 'brand' } : { ...d.page };
  const busy = page.type !== 'white' && page.type !== 'color';
  return { page, card: { ...d.card, style: d.card.style === 'plain' && busy ? 'glass' : d.card.style }, blocks };
}

export const BLOCKS: Record<Exclude<BlockType, 'form'>, { label: string; icon: string; make: () => Record<string, any> }> = {
  logo: { label: 'Logo', icon: '🏷️', make: () => ({ size: 'md', showName: true, plate: true, align: 'left' }) },
  heading: { label: 'Heading', icon: '🔠', make: () => ({ text: 'Welcome back!', size: 'xl', align: 'left' }) },
  text: { label: 'Text', icon: '📝', make: () => ({ text: 'Write something for your schools here.', size: 'md', align: 'left' }) },
  image: { label: 'Picture', icon: '🖼️', make: () => ({ height: 220, fit: 'cover', rounded: true, align: 'center' }) },
  video: { label: 'Video', icon: '🎬', make: () => ({ height: 240, rounded: true, autoplay: true, controls: false, loop: true, align: 'center' }) },
  highlights: { label: 'Bullet points', icon: '✅', make: () => ({ items: ['Books and licences in one place', 'A joyful classroom for children', 'Safe and private'], icon: '✓', align: 'left' }) },
  button: { label: 'Link button', icon: '🔗', make: () => ({ label: 'Visit our website', url: 'https://', style: 'outline', align: 'left' }) },
  contact: { label: 'Contact details', icon: '☎️', make: () => ({ align: 'left' }) },
  install: { label: 'Install app button', icon: '📲', make: () => ({ align: 'center' }) },
  register: { label: 'Register school link', icon: '🏫', make: () => ({}) },
  spacer: { label: 'Empty space', icon: '↕️', make: () => ({ height: 32 }) },
};
export const blockLabel = (t: BlockType) => (t === 'form' ? 'Sign-in form' : BLOCKS[t].label);
export const imageUrl = (id?: string) => (id ? `/api/branding/login-image/${id}` : '');
export const videoUrl = (id?: string) => (id ? `/api/branding/login-video/${id}` : '');
