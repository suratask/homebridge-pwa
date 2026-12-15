// °F or °C. Follows the device's language until the person chooses.
export type Unit = 'auto' | 'F' | 'C';
const KEY = 'hb.units';

export const getUnit = (): Unit => {
  const u = localStorage.getItem(KEY);
  return u === 'F' || u === 'C' ? u : 'auto';
};
export const setUnit = (u: Unit) => localStorage.setItem(KEY, u);
export const fahrenheit = () => (getUnit() === 'auto' ? navigator.language === 'en-US' : getUnit() === 'F');
/** 21 → "70°" or "21.0°" */
export const degrees = (c: number) => (fahrenheit() ? `${Math.round(c * 9 / 5 + 32)}°` : `${c.toFixed(1)}°`);
