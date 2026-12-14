// A module augmentation replaces the module unless its file is a module itself, so this one
// imports what it names.
import type { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'

declare module 'vue' {
  interface GlobalComponents {
    /** Font Awesome's icon, registered for every template in main.ts. */
    FontAwesomeIcon: typeof FontAwesomeIcon
  }
}
