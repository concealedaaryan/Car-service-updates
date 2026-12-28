import type { ComponentType } from 'react';
import type { IconProps, IconWeight } from '@phosphor-icons/react';
import {
  ArrowBendUpLeft as PhArrowBendUpLeft,
  ArrowLeft as PhArrowLeft,
  ArrowRight as PhArrowRight,
  ArrowSquareOut as PhArrowSquareOut,
  ArrowUpRight as PhArrowUpRight,
  ArrowsClockwise as PhArrowsClockwise,
  Backspace as PhBackspace,
  BellRinging as PhBellRinging,
  Camera as PhCamera,
  Car as PhCar,
  CaretLeft as PhCaretLeft,
  CaretRight as PhCaretRight,
  ChatCircle as PhChatCircle,
  Check as PhCheck,
  CheckCircle as PhCheckCircle,
  Checks as PhChecks,
  ChartBar as PhChartBar,
  CircleNotch as PhCircleNotch,
  ClipboardText as PhClipboardText,
  CloudSlash as PhCloudSlash,
  Copy as PhCopy,
  DownloadSimple as PhDownloadSimple,
  GearSix as PhGearSix,
  House as PhHouse,
  Images as PhImages,
  Info as PhInfo,
  Key as PhKey,
  MagnifyingGlass as PhMagnifyingGlass,
  MapPin as PhMapPin,
  PaperPlaneTilt as PhPaperPlaneTilt,
  PencilSimple as PhPencilSimple,
  Plus as PhPlus,
  PlusCircle as PhPlusCircle,
  ShieldCheck as PhShieldCheck,
  SignOut as PhSignOut,
  Trash as PhTrash,
  Tray as PhTray,
  UploadSimple as PhUploadSimple,
  User as PhUser,
  Users as PhUsers,
  Warning as PhWarning,
  Wrench as PhWrench,
  X as PhX,
} from '@phosphor-icons/react';

/**
 * Icon layer.
 *
 * Every glyph is a Phosphor SVG — a drawn path at a real weight. Nothing in the
 * app uses a character, an emoji or a bitmap where an icon belongs; the only
 * non-ASCII left in the UI is punctuation (`·` between two facts, `—` for an
 * empty value), which is typography, not iconography.
 *
 * Two rules, and both are about legibility on a phone:
 *
 *  - Phosphor's `light` weight is a hairline (≈0.6px at 24px, ≈0.9px at 36px).
 *    It reads as a faint sketch, so no icon is drawn with it.
 *  - Small glyphs — 13px chips, 15px marks inside buttons — get `bold` so they
 *    keep an edge; everything else is `regular`.
 *
 * Call sites were written against Lucide's `strokeWidth`, which Phosphor ignored:
 * it landed on the SVG as an attribute with no `stroke` to apply to. It is now
 * read and mapped onto a weight, so the intent in the call site is what renders.
 * The old Lucide names are kept so call sites read the same.
 */
type Glyph = ComponentType<IconProps>;

function resolveWeight(size: IconProps['size'], strokeWidth: IconProps['strokeWidth']): IconWeight {
  const px = Number(size);
  const fromSize: IconWeight = Number.isFinite(px) && px < 16 ? 'bold' : 'regular';
  if (strokeWidth === undefined) return fromSize;
  const stroke = Number(strokeWidth);
  if (!Number.isFinite(stroke)) return fromSize;
  // Regular is ~2 units at 24px; an ask above that is bold, anything finer stays regular.
  return stroke > 1.9 ? 'bold' : 'regular';
}

function icon(Glyph: Glyph) {
  function Icon({ size = 20, weight, strokeWidth, ...rest }: IconProps) {
    return <Glyph size={size} weight={weight ?? resolveWeight(size, strokeWidth)} {...rest} />;
  }
  Icon.displayName = Glyph.displayName ?? 'Icon';
  return Icon;
}

export const AlertTriangle = icon(PhWarning);
export const TriangleAlert = icon(PhWarning);
export const ArrowLeft = icon(PhArrowLeft);
export const ArrowRight = icon(PhArrowRight);
export const ArrowUpRight = icon(PhArrowUpRight);
export const BellRing = icon(PhBellRinging);
export const Camera = icon(PhCamera);
export const Car = icon(PhCar);
export const Check = icon(PhCheck);
export const CheckCheck = icon(PhChecks);
export const CheckCircle2 = icon(PhCheckCircle);
export const ChartBar = icon(PhChartBar);
export const ChevronLeft = icon(PhCaretLeft);
export const ChevronRight = icon(PhCaretRight);
export const ClipboardList = icon(PhClipboardText);
export const CloudOff = icon(PhCloudSlash);
export const Copy = icon(PhCopy);
export const Download = icon(PhDownloadSimple);
export const Delete = icon(PhBackspace);
export const ExternalLink = icon(PhArrowSquareOut);
export const Home = icon(PhHouse);
export const Images = icon(PhImages);
export const Inbox = icon(PhTray);
export const Info = icon(PhInfo);
export const KeyRound = icon(PhKey);
export const Loader2 = icon(PhCircleNotch);
export const LogOut = icon(PhSignOut);
export const MapPin = icon(PhMapPin);
export const MessageCircle = icon(PhChatCircle);
export const Pencil = icon(PhPencilSimple);
export const Plus = icon(PhPlus);
export const PlusCircle = icon(PhPlusCircle);
export const RefreshCw = icon(PhArrowsClockwise);
export const Reply = icon(PhArrowBendUpLeft);
export const Search = icon(PhMagnifyingGlass);
export const Send = icon(PhPaperPlaneTilt);
export const Settings = icon(PhGearSix);
export const ShieldCheck = icon(PhShieldCheck);
export const Trash2 = icon(PhTrash);
export const Upload = icon(PhUploadSimple);
export const User = icon(PhUser);
export const Users = icon(PhUsers);
export const Wrench = icon(PhWrench);
export const X = icon(PhX);
