import { createElement, type ComponentType, type SVGProps } from "react";
import arrowUpRightGlyph from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import auditGlyph from "@hugeicons/core-free-icons/Audit01Icon";
import bookOpenGlyph from "@hugeicons/core-free-icons/BookOpen01Icon";
import bookBookmarkGlyph from "@hugeicons/core-free-icons/BookBookmark01Icon";
import checkGlyph from "@hugeicons/core-free-icons/Tick02Icon";
import chevronDownGlyph from "@hugeicons/core-free-icons/ArrowDown01Icon";
import chevronRightGlyph from "@hugeicons/core-free-icons/ArrowRight01Icon";
import chevronUpGlyph from "@hugeicons/core-free-icons/ArrowUp01Icon";
import closeGlyph from "@hugeicons/core-free-icons/Cancel01Icon";
import dashboardGlyph from "@hugeicons/core-free-icons/DashboardSquare01Icon";
import editGlyph from "@hugeicons/core-free-icons/Edit02Icon";
import eyeGlyph from "@hugeicons/core-free-icons/ViewIcon";
import eyeOffGlyph from "@hugeicons/core-free-icons/ViewOffSlashIcon";
import folderGlyph from "@hugeicons/core-free-icons/Folder01Icon";
import githubGlyph from "@hugeicons/core-free-icons/GithubIcon";
import googleGlyph from "@hugeicons/core-free-icons/GoogleIcon";
import homeGlyph from "@hugeicons/core-free-icons/Home01Icon";
import keyboardGlyph from "@hugeicons/core-free-icons/KeyboardIcon";
import menuGlyph from "@hugeicons/core-free-icons/Menu01Icon";
import languagesGlyph from "@hugeicons/core-free-icons/LanguagesIcon";
import loginGlyph from "@hugeicons/core-free-icons/Login01Icon";
import logoutGlyph from "@hugeicons/core-free-icons/Logout01Icon";
import monitorGlyph from "@hugeicons/core-free-icons/MonitorIcon";
import moonGlyph from "@hugeicons/core-free-icons/Moon02Icon";
import moreHorizontalGlyph from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import playGlyph from "@hugeicons/core-free-icons/PlayIcon";
import plusGlyph from "@hugeicons/core-free-icons/Add01Icon";
import pulseGlyph from "@hugeicons/core-free-icons/Pulse01Icon";
import panelLeftCloseGlyph from "@hugeicons/core-free-icons/PanelLeftCloseIcon";
import panelLeftOpenGlyph from "@hugeicons/core-free-icons/PanelLeftOpenIcon";
import rocketGlyph from "@hugeicons/core-free-icons/Rocket01Icon";
import searchGlyph from "@hugeicons/core-free-icons/Search01Icon";
import settingsGlyph from "@hugeicons/core-free-icons/Settings01Icon";
import shieldUserGlyph from "@hugeicons/core-free-icons/ShieldUserIcon";
import slidersHorizontalGlyph from "@hugeicons/core-free-icons/SlidersHorizontalIcon";
import stopGlyph from "@hugeicons/core-free-icons/StopIcon";
import sunGlyph from "@hugeicons/core-free-icons/Sun01Icon";
import terminalGlyph from "@hugeicons/core-free-icons/ComputerTerminal01Icon";
import unfoldMoreGlyph from "@hugeicons/core-free-icons/UnfoldMoreIcon";
import userGlyph from "@hugeicons/core-free-icons/UserIcon";
import userMultipleGlyph from "@hugeicons/core-free-icons/UserMultiple02Icon";

type IconGlyph = readonly (readonly [string, Readonly<Record<string, string | number>>])[];

interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  size?: number | string;
  absoluteStrokeWidth?: boolean;
}

export type IconComponent = ComponentType<IconProps>;

function renderIcon(
  glyph: IconGlyph,
  {
    color = "currentColor",
    size = 24,
    strokeWidth,
    absoluteStrokeWidth = false,
    ...rest
  }: IconProps,
) {
  const calculatedStrokeWidth =
    strokeWidth !== undefined
      ? absoluteStrokeWidth
        ? (Number(strokeWidth) * 24) / Number(size)
        : strokeWidth
      : undefined;
  const strokeProps =
    calculatedStrokeWidth !== undefined
      ? { strokeWidth: calculatedStrokeWidth, stroke: "currentColor" }
      : undefined;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      color={color}
      {...strokeProps}
      {...rest}
    >
      {glyph.map(([tag, attrs]) =>
        createElement(tag, strokeProps ? { ...attrs, ...strokeProps, key: attrs.key } : attrs),
      )}
    </svg>
  );
}

export const ArrowUpRightIcon = (props: IconProps) => renderIcon(arrowUpRightGlyph, props);
export const AuditIcon = (props: IconProps) => renderIcon(auditGlyph, props);
export const BookOpenIcon = (props: IconProps) => renderIcon(bookOpenGlyph, props);
export const CheckIcon = (props: IconProps) => renderIcon(checkGlyph, props);
export const ChevronDownIcon = (props: IconProps) => renderIcon(chevronDownGlyph, props);
export const ChevronRightIcon = (props: IconProps) => renderIcon(chevronRightGlyph, props);
export const ChevronUpIcon = (props: IconProps) => renderIcon(chevronUpGlyph, props);
export const CloseIcon = (props: IconProps) => renderIcon(closeGlyph, props);
export const DashboardIcon = (props: IconProps) => renderIcon(dashboardGlyph, props);
export const EditIcon = (props: IconProps) => renderIcon(editGlyph, props);
export const EyeIcon = (props: IconProps) => renderIcon(eyeGlyph, props);
export const EyeOffIcon = (props: IconProps) => renderIcon(eyeOffGlyph, props);
export const FolderIcon = (props: IconProps) => renderIcon(folderGlyph, props);
export const GitHubIcon = (props: IconProps) => renderIcon(githubGlyph, props);
export const GoogleIcon = (props: IconProps) => renderIcon(googleGlyph, props);
export const HomeIcon = (props: IconProps) => renderIcon(homeGlyph, props);
export const KeyboardIcon = (props: IconProps) => renderIcon(keyboardGlyph, props);
export const BookBookmarkIcon = (props: IconProps) => renderIcon(bookBookmarkGlyph, props);
export const LanguagesIcon = (props: IconProps) => renderIcon(languagesGlyph, props);
export const LoginIcon = (props: IconProps) => renderIcon(loginGlyph, props);
export const LogoutIcon = (props: IconProps) => renderIcon(logoutGlyph, props);
export const PanelLeftCloseIcon = (props: IconProps) => renderIcon(panelLeftCloseGlyph, props);
export const PanelLeftOpenIcon = (props: IconProps) => renderIcon(panelLeftOpenGlyph, props);
export const MenuIcon = (props: IconProps) => renderIcon(menuGlyph, props);
export const MonitorIcon = (props: IconProps) => renderIcon(monitorGlyph, props);
export const MoonIcon = (props: IconProps) => renderIcon(moonGlyph, props);
export const MoreHorizontalIcon = (props: IconProps) => renderIcon(moreHorizontalGlyph, props);
export const PlayIcon = (props: IconProps) => renderIcon(playGlyph, props);
export const PlusIcon = (props: IconProps) => renderIcon(plusGlyph, props);
export const PulseIcon = (props: IconProps) => renderIcon(pulseGlyph, props);
export const RocketIcon = (props: IconProps) => renderIcon(rocketGlyph, props);
export const SearchIcon = (props: IconProps) => renderIcon(searchGlyph, props);
export const SettingsIcon = (props: IconProps) => renderIcon(settingsGlyph, props);
export const ShieldUserIcon = (props: IconProps) => renderIcon(shieldUserGlyph, props);
export const SlidersHorizontalIcon = (props: IconProps) =>
  renderIcon(slidersHorizontalGlyph, props);
export const StopIcon = (props: IconProps) => renderIcon(stopGlyph, props);
export const SunIcon = (props: IconProps) => renderIcon(sunGlyph, props);
export const TerminalIcon = (props: IconProps) => renderIcon(terminalGlyph, props);
export const UnfoldMoreIcon = (props: IconProps) => renderIcon(unfoldMoreGlyph, props);
export const UserIcon = (props: IconProps) => renderIcon(userGlyph, props);
export const UserMultipleIcon = (props: IconProps) => renderIcon(userMultipleGlyph, props);
