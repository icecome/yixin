from __future__ import annotations


def srgb_channel(value: int) -> float:
    channel = value / 255
    return channel / 12.92 if channel <= 0.03928 else ((channel + 0.055) / 1.055) ** 2.4


def luminance(hex_color: str) -> float:
    value = hex_color.lstrip("#")
    if len(value) != 6:
        raise ValueError(f"expect hex color like #RRGGBB, got {hex_color!r}")
    red, green, blue = (int(value[index : index + 2], 16) for index in (0, 2, 4))
    return 0.2126 * srgb_channel(red) + 0.7152 * srgb_channel(green) + 0.0722 * srgb_channel(blue)


def contrast_ratio(foreground: str, background: str) -> float:
    foreground_luminance = luminance(foreground)
    background_luminance = luminance(background)
    brightest = max(foreground_luminance, background_luminance)
    darkest = min(foreground_luminance, background_luminance)
    return (brightest + 0.05) / (darkest + 0.05)


PAIRS = [
    ("正文/纸底", "#1D2733", "#F7F4E9", 4.5),
    ("正文/白卡", "#1D2733", "#FFFFFF", 4.5),
    ("次文/纸底", "#5A6577", "#F7F4E9", 4.5),
    ("次文/白卡", "#5A6577", "#FFFFFF", 4.5),
    ("深墨卡主字", "#F7F4E9", "#17243A", 4.5),
    ("深墨卡次字", "#A8B4C8", "#17243A", 4.5),
    ("琥珀按钮深字", "#1D2733", "#F6A609", 4.5),
    ("白字琥珀底（预期失败）", "#FFFFFF", "#F6A609", 4.5),
    ("焦点环/纸底", "#1D2733", "#F7F4E9", 3.0),
    ("错误/纸底", "#B3261E", "#F7F4E9", 4.5),
    ("成功/纸底", "#2E6B4F", "#F7F4E9", 4.5),
    ("暗色正文/暗底", "#F7F4E9", "#121821", 4.5),
    ("暗色次文/暗面", "#A8B4C8", "#1E2B42", 4.5),
    ("暗色焦点环/暗面", "#F6A609", "#1E2B42", 3.0),
]


if __name__ == "__main__":
    for name, foreground, background, minimum in PAIRS:
        ratio = contrast_ratio(foreground, background)
        passed = ratio >= minimum
        print(f"{name}: {ratio:.2f}:1 (门槛 {minimum:.1f}:1) {'PASS' if passed else 'FAIL'}")
