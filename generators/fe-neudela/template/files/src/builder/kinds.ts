import {
  AlignLeft, BadgeCheck, Calendar, CalendarClock, Camera, CircleDot, Clock, Gauge, Hash, Heading, Info, ListChecks, Megaphone, Paperclip, Percent, Signature, SquareCheck,
  SquareChevronDown, ThumbsUp, Type,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FieldType } from '../fill/engine';
import type { WORDS } from './text';

/** The kinds of questions as they are offered, those most often needed first in each group. */
export const GROUPS: { key: keyof typeof WORDS.groups; kinds: FieldType[] }[] = [
  { key: 'choice', kinds: ['yes_no', 'pass_fail', 'radio_button', 'multi_select', 'single_select', 'checkbox'] },
  { key: 'text', kinds: ['short_text', 'long_text'] },
  { key: 'number', kinds: ['number', 'decimal', 'rating'] },
  { key: 'time', kinds: ['date', 'time', 'date_time'] },
  { key: 'proof', kinds: ['photo_upload', 'file_attachment', 'digital_signature'] },
  { key: 'note', kinds: ['instruction', 'static_information', 'section_header'] },
];

export const KIND_ICONS: Record<FieldType, LucideIcon> = {
  short_text: Type,
  long_text: AlignLeft,
  number: Hash,
  decimal: Percent,
  rating: Gauge,
  yes_no: ThumbsUp,
  pass_fail: BadgeCheck,
  radio_button: CircleDot,
  single_select: SquareChevronDown,
  multi_select: ListChecks,
  checkbox: SquareCheck,
  date: Calendar,
  time: Clock,
  date_time: CalendarClock,
  photo_upload: Camera,
  file_attachment: Paperclip,
  digital_signature: Signature,
  instruction: Megaphone,
  static_information: Info,
  section_header: Heading,
};
