import {
  AlarmClock, Archive, ArrowRight, Ban, BadgeCheck, BellRing, Box, Boxes, Building2, Calendar, CalendarClock, Check, CircleAlert, CircleCheck, CircleDot, CircleHelp, CirclePause, CirclePlay,
  CircleSlash, CircleX, ClipboardCheck, ClipboardList, CornerDownRight, CreditCard, FileCheck, FilePlus2, FileText, Flag, Forward, Handshake, Hourglass, Inbox, KeyRound, ListChecks, LoaderCircle,
  Lock, Mail, MapPin, Megaphone, MessageSquare, Minus, Package, PackageCheck, PackageOpen, PackagePlus, PackageX, Pencil, Phone, Plus, Printer, ReceiptText, RefreshCw, RotateCcw, Search, Send,
  ShieldCheck, ShoppingCart, SkipForward, Split, SquarePen, Star, Store, Tag, Trash2, TriangleAlert, Truck, Undo2, Upload, User, UserCheck, UserPlus, Users, Wallet, Warehouse, Workflow, Wrench, Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// The icons the actions of an app name (capabilities: `icon`). Only these come along with the page; an action with
// another one gets the usual one of its kind.

const ICONS: Record<string, LucideIcon> = {
  AlarmClock, Archive, ArrowRight, Ban, BadgeCheck, BellRing, Box, Boxes, Building2, Calendar, CalendarClock, Check, CircleAlert, CircleCheck, CircleDot, CircleHelp, CirclePause, CirclePlay,
  CircleSlash, CircleX, ClipboardCheck, ClipboardList, CornerDownRight, CreditCard, FileCheck, FilePlus2, FileText, Flag, Forward, Handshake, Hourglass, Inbox, KeyRound, ListChecks, LoaderCircle,
  Lock, Mail, MapPin, Megaphone, MessageSquare, Minus, Package, PackageCheck, PackageOpen, PackagePlus, PackageX, Pencil, Phone, Plus, Printer, ReceiptText, RefreshCw, RotateCcw, Search, Send,
  ShieldCheck, ShoppingCart, SkipForward, Split, SquarePen, Star, Store, Tag, Trash2, TriangleAlert, Truck, Undo2, Upload, User, UserCheck, UserPlus, Users, Wallet, Warehouse, Workflow, Wrench, Zap,
};

export const iconNamed = (name: string | undefined, usual = 'SquarePen'): LucideIcon => ICONS[name ?? ''] ?? ICONS[usual];
