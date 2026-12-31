import type { Access } from '../service/access';
import type { Keeper } from '../resource/place';

/**
 * What an app that shows a page of this one may hand to it, as its property `host`: a portal, where this component has
 * an app of its own. Without it the page asks for itself who the user is, and keeps its place in memory.
 */
export interface Host {
  /** Who the user is and what they may do with the collections of this app. */
  access?: Access;
  /** The address of that app says where on the page one is: a refresh, Back and a link lead there. */
  place?: Keeper;
  /** A request was answered with 401: nobody is signed in any more. */
  ended?: () => void;
  /** One was answered with 403: what the user may do has changed. */
  refused?: () => void;
}
