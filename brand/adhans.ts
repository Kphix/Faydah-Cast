import aaqibAzeez from "./adhans/aaqib-azeez.mp3";

// The adhan recordings members can choose for their prayer alerts. Put each file in brand/adhans/ and import it here.
// Only use a recording you made or have written permission or a licence for, and add its credit to the README.
// While the list is empty, the choice "Adhan" is hidden and the other alerts still work.
export interface Adhan {
  /** Saved with people's settings, so don't change it later. */
  id: string;
  name: string;
  file: string;
  /** Fajr has a line the others don't. Without its own recording, Fajr rings with the beep. */
  fajr: string | null;
}
export const adhans: Adhan[] = [
  { id: "aaqib-azeez", name: "Aaqib Azeez", file: aaqibAzeez, fajr: null },
];
