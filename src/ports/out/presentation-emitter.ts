import { PresentationPlan } from '../../domain';
import { ParsedDiagrams } from './svg-parser';

export interface PresentationEmitter<TParsed extends ParsedDiagrams> {
  emit(parsed: TParsed, plan: PresentationPlan): string;
}
