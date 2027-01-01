import type { GameState, Role } from './types';

/**
 * The fair-play rule, in one place.
 *
 * Engine output is allowed only when the game on the page is over, or is being played by other
 * people. Anything we cannot positively identify counts as the user's own running game. While the
 * user is playing a person in any tab, every tab is locked, so a second tab is not a way around it.
 */
export type Mode = 'locked' | 'live' | 'review' | 'idle';

export interface Verdict {
  mode: Mode;
  message: string;
}

export interface ActiveGame {
  tabId: number;
  site: string;
  gameId: string;
}

/**
 * `page` is the role on the page itself. It matters when `state` is an old game opened from the
 * list: reviewing one is still off while the page behind it has the user's own running game.
 */
export function judge(state: Pick<GameState, 'role' | 'unsupportedVariant'> | null, active: ActiveGame[], page: Role = 'none'): Verdict {
  const own: Role = state?.role ?? 'none';
  const role = page === 'playing' || page === 'unknown' ? page : own;
  if (role === 'playing') {
    return { mode: 'locked', message: 'You are playing. Analysis opens when the game ends.' };
  }
  if (active.length > 0) {
    return {
      mode: 'locked',
      message: `You have a game running on ${active[0].site}. Analysis is off in every tab until it ends.`,
    };
  }
  if (role === 'none') return { mode: 'idle', message: 'Pick one of your games to analyse it.' };
  if (role !== 'spectating' && role !== 'finished') {
    return { mode: 'locked', message: "Can't confirm that you are only watching, so analysis stays off." };
  }
  if (state?.unsupportedVariant) {
    return { mode: 'locked', message: `${state.unsupportedVariant} games are not supported yet.` };
  }
  return role === 'finished' ? { mode: 'review', message: '' } : { mode: 'live', message: '' };
}

export const engineAllowed = (v: Verdict): boolean => v.mode === 'live' || v.mode === 'review';

const DECISIVE = new Set(['1-0', '0-1', '1/2-1/2']);
export const isFinalResult = (r: string | undefined | null): boolean => !!r && DECISIVE.has(r.replace(/½/g, '1/2'));
