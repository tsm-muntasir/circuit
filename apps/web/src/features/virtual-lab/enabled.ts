/**
 * The Virtual Lab is on unless the build says otherwise (`VITE_VIRTUAL_LAB=false`). The switch lets a deployment hide
 * the module while it is still being built (docs/virtual-lab/06 section 7).
 */
export const VIRTUAL_LAB_ENABLED: boolean = import.meta.env?.VITE_VIRTUAL_LAB !== 'false';
