// Les instants affichés par le cockpit : toujours à l'heure de Zurich, quel que soit le fuseau
// du navigateur.
import { FUSEAU } from "./calendrier/semaine";

/** Un instant (ISO ou millisecondes) en « fr-CH », à Zurich. Sans options : date et heure. */
export function formaterInstant(instant: string | number, options: Omit<Intl.DateTimeFormatOptions, "timeZone"> = {}): string {
  return new Date(instant).toLocaleString("fr-CH", { ...options, timeZone: FUSEAU });
}
