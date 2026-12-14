import { formatValue } from '@eee/circuit-engine';
import type { SchematicComponent } from '@eee/circuit-engine';

function num(component: SchematicComponent, key: string): number | undefined {
  const value = component.params[key];
  return typeof value === 'number' ? value : undefined;
}

function show(component: SchematicComponent, key: string, unit: string): string {
  const value = num(component, key);
  return value === undefined ? '?' : formatValue(value, unit);
}

/** Text shown under a part on the canvas, for example "4.7 kΩ". Empty when there is nothing to show. */
export function valueLabel(component: SchematicComponent): string {
  switch (component.type) {
    case 'resistor':
      return show(component, 'resistance', 'Ω');
    case 'capacitor':
      return show(component, 'capacitance', 'F');
    case 'inductor':
      return show(component, 'inductance', 'H');
    case 'dc_voltage':
      return show(component, 'voltage', 'V');
    case 'dc_current':
      return show(component, 'current', 'A');
    case 'ac_voltage':
      return `${show(component, 'amplitude', 'V')} @ ${show(component, 'frequency', 'Hz')}`;
    case 'ac_current':
      return `${show(component, 'amplitude', 'A')} @ ${show(component, 'frequency', 'Hz')}`;
    case 'switch':
      return component.params['closed'] === true ? 'closed' : 'open';
    case 'vcvs':
    case 'amplifier_ideal':
      return `gain ${show(component, 'gain', '')}`;
    case 'vccs':
      return show(component, 'transconductance', 'S');
    case 'ccvs':
      return show(component, 'transresistance', 'Ω');
    case 'cccs':
      return `gain ${show(component, 'gain', '')}`;
    case 'transformer_ideal':
      return `${show(component, 'turnsRatio', '')}:1`;
    case 'zener':
      return show(component, 'breakdownVoltage', 'V');
    default:
      return '';
  }
}
