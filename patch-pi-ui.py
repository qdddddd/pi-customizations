from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import json
import re
import shutil
import tempfile

CHUNK = Path("dist/bundle/chunks/chunk-KSDI5FD4.js")
ORIGINAL = "5558c943edf1c00ca788788bc6b041d6a70a50ae7e646be2192ad399f1df7e34"
DIMMED = "f6ce8f2f9a362ab9491d50a4c9d782e6c823cd86e7c7a34516d005bace53d079"
COMMAND_COMPACT = "3d4c3f70bdf94895dc23f60aab00fe730d73354ffa9e370a41016d42b2612125"
THINKING_YELLOW = "0aba5b283d7c6418e120c78ae0c523ce5fb299da02d3d497eea0fb855fdf17de"
ORANGE_USER_BAR = "d65285128c128a561ea6f3559b6f536f859ebc67fdf3e460a18a3cb3b3b926f0"
PURPLE_USER_BAR = "ebd60ca712c60bfa599726f1277adf892da33543f9cfac0fa3b48a8993419cb0"
BORDER_MUTED = "e28058001fcffdeed2c4aef066853059489480626ec3a8ad42d5a489293c434f"
WRITE_COMPACT = "0a41fed9eac5c08d0c18bc7c2fc5c6103e9cbd4c716fbeeb38678ff68e2dc618"
CUSTOM = "8cd352ad374d534c76e6d259b06016b9ed0362d99964aa5ff5a0646b1e552bc3"
PREVIOUS_CUSTOM = "4eb0c487ad40b31cdac82f582aed1e5098cb3883c24d38cd0c0ee65f3a50e9a8"
COMMAND_COLORS = (
    ('theme.fg("toolTitle",`${prompt} ${commandDisplay}`)', 'theme.fg("muted",`${prompt} ${commandDisplay}`)'),
    ('theme.fg(this.colorKey,`$ ${this.command}`)', 'theme.fg("muted",`$ ${this.command}`)'),
)
COMMAND_PREVIEW = (
    (
        "function createShellRenderers(prompt){",
        "class ShellCommandPreview extends Text{"
        "render(width){const lines=super.render(width);"
        "if(this.commandExpanded||lines.length<=3)return lines;"
        "if(this.previewSource!==lines){this.previewSource=lines;"
        'this.previewLines=[...lines.slice(0,2),theme.fg("muted",truncateToWidth(" … click to expand",width))]} '
        "return this.previewLines}}function createShellRenderers(prompt){",
    ),
    (
        'let text=context.lastComponent??new Text("",0,0);return text.setText(formatShellCall(args,prompt)),text',
        'let text=context.lastComponent??new ShellCommandPreview("",0,0);'
        'return text.commandExpanded=context.expanded,text.setText(formatShellCall(args,prompt)),text',
    ),
    (
        'super(),this.command=command,this.colorKey=excludeFromContext?',
        'super(),this.command=command,this.commandUi=ui,this.colorKey=excludeFromContext?',
    ),
    (
        'let header=new Text(theme.fg("muted",`$ ${this.command}`),this.outputPad,0);if(this.contentContainer.addChild(header),',
        'let header=new ShellCommandPreview(theme.fg("muted",`$ ${this.command}`),this.outputPad,0);'
        'header.commandExpanded=this.expanded;'
        'if(this.contentContainer.addChild(new MouseRegion(header,event=>{'
        'if(event.type!=="click"||event.button!=="left")return;'
        'this.setExpanded(!this.expanded),this.commandUi.requestRender();return {handled:!0}})),',
    ),
)
THINKING_COLORS = (
    (
        'theme.italic(theme.fg("thinkingText",this.hiddenThinkingLabel))',
        'theme.fg("thinkingText",this.hiddenThinkingLabel)',
    ),
    (
        'this.markdownTheme,{color:text=>theme.fg("thinkingText",text),italic:!0}',
        '{...this.markdownTheme,italic:text=>text},{color:text=>theme.fg("thinkingText",text)}',
    ),
)
THINKING_WEIGHT = (
    (
        '{...this.markdownTheme,italic:text=>text},{color:text=>theme.fg("thinkingText",text)}',
        '{...this.markdownTheme,italic:text=>text,bold:text=>text},{color:text=>theme.fg("thinkingText",text)}',
    ),
)
WRITE_PREVIEW = (
    (
        'function formatWriteCall(args,options,theme2,cache2,highlighter,cwd){'
        'let rawPath=str(args?.file_path??args?.path),fileContent=str(args?.content),',
        '''function writePreview(content) {
    let words = 0;
    let end = 0;
    for (const word of content.matchAll(/\\S+/g)) {
        if (++words > 100) return content.slice(0, end);
        end = word.index + word[0].length;
    }
    return content;
}
function formatWriteCall(rawPath,fileContent,wordClipped,options,theme2,cache2,highlighter,cwd){let ''',
    ),
    (
        'totalLines=lines.length,maxLines=options.expanded?lines.length:10,displayLines=lines.slice(0,maxLines),'
        'remaining=lines.length-maxLines;',
        'maxLines=options.expanded?lines.length:10,displayLines=lines.slice(0,maxLines),'
        'clipped=wordClipped||lines.length>maxLines;',
    ),
    (
        'remaining>0&&(text+=`${theme2.fg("muted",`\n... (${remaining} more lines, ${totalLines} total,`)} '
        '${keyHint("app.tools.expand","to expand")}${theme2.fg("muted",")")}`)',
        '''clipped&&(text+=`\\n${theme2.fg("muted","… click")}${
            keyText("app.tools.expand")
                ? ` ${theme2.fg("muted","or")} ${keyHint("app.tools.expand","to expand")}`
                : theme2.fg("muted"," to expand")
        }`)''',
    ),
    (
        'fileContent=str(renderArgs?.content),component=context.lastComponent??new WriteCallRenderComponent;',
        '''fullContent=str(renderArgs?.content),
    fileContent=fullContent===null||context.expanded?fullContent:writePreview(fullContent),
    component=context.lastComponent??new WriteCallRenderComponent;''',
    ),
    (
        'formatWriteCall(renderArgs,{expanded:context.expanded,isPartial:context.isPartial},',
        'formatWriteCall(rawPath,fileContent,fileContent!==fullContent,{expanded:context.expanded},',
    ),
)
PATH_COLOR_CALLS = (
    (
        'function formatReadCall(args,theme2,cwd){let pathDisplay=renderToolPath(str(args?.file_path??args?.path),theme2,cwd);',
        'function formatReadCall(args,theme2,cwd){let pathDisplay=renderToolPath(str(args?.file_path??args?.path),theme2,cwd,{aqua:true});',
    ),
    (
        'pathDisplay=renderToolPath(rawPath,theme2,cwd),text=`${theme2.fg("toolTitle",theme2.bold("write"))}',
        'pathDisplay=renderToolPath(rawPath,theme2,cwd,{aqua:true}),text=`${theme2.fg("toolTitle",theme2.bold("write"))}',
    ),
)
REPLACEMENTS = (
    (
        'new Markdown(this.text,this.outputPad,1,this.markdownTheme,{color:content=>theme.fg("userMessageText",content),bgColor:content=>theme.bg("userMessageBg",content)}',
        'new Markdown(this.text,2,0,this.markdownTheme,{color:content=>theme.fg("userMessageText",content),bgColor:content=>theme.bg("userMessageBg",content.startsWith(" ")?theme.fg("accent","▎")+content.slice(1):content)}',
    ),
    (
        'this.contentBox=new Box(1,1,text=>theme.bg("toolPendingBg",text)),this.contentText=new Text("",1,1,text=>theme.bg("toolPendingBg",text))',
        'this.contentBox=new Box(1,0,text=>theme.bg("toolPendingBg",text)),this.contentText=new Text("",1,0,text=>theme.bg("toolPendingBg",text))',
    ),
    ('this.box=new Box(1,1,t=>theme.bg("customMessageBg",t))', 'this.box=new Box(1,0)'),
    (
        'let bgFn=this.isPartial?text=>theme.bg("toolPendingBg",text):this.result?.isError?text=>theme.bg("toolErrorBg",text):text=>theme.bg("toolSuccessBg",text),hasContent=!1;',
        'let railColor=this.result?.isError?"error":this.isPartial?"warning":"muted",bgFn=text=>text.startsWith(" ")?theme.fg(railColor,"┊")+text.slice(1):text,showResult=this.expanded||this.isPartial||this.result?.isError||this.getRenderShell()==="self",hasContent=!1;',
    ),
    (
        'renderContainer.setBgFn(bgFn),renderContainer.setPaddingX(this.outputPad)',
        'renderContainer.setBgFn(bgFn),renderContainer.setPaddingX(2)',
    ),
    (
        'if(this.result){let resultRenderer=this.getResultRenderer();',
        'if(this.result&&showResult){let resultRenderer=this.getResultRenderer();',
    ),
    (
        'this.contentText.setPaddingX(this.outputPad),this.contentText.setText(this.formatToolExecution())',
        'this.contentText.setPaddingX(2),this.contentText.setText(showResult?this.formatToolExecution():formatToolCallWithArgs(this.toolName,this.args,theme,!1))',
    ),
    ('theme.fg("toolTitle",theme.bold(`${prompt} ${commandDisplay}`))', 'theme.fg("toolTitle",`${prompt} ${commandDisplay}`)'),
    ('theme.fg(this.colorKey,theme.bold(`$ ${this.command}`))', 'theme.fg(this.colorKey,`$ ${this.command}`)'),
    *COMMAND_COLORS,
    *COMMAND_PREVIEW,
    *THINKING_COLORS,
    *THINKING_WEIGHT,
    ('theme.fg("accent","▎")', 'theme.fg("border","▎")'),
    (
        'let railColor=this.result?.isError?"error":this.isPartial?"warning":"muted",bgFn=',
        'let railColor=this.result?.isError?"error":this.isPartial?"warning":"borderMuted",bgFn=',
    ),
    *WRITE_PREVIEW,
    *PATH_COLOR_CALLS,
)
ORANGE_USER_BAR_STEPS = len(REPLACEMENTS) - len(WRITE_PREVIEW) - len(PATH_COLOR_CALLS) - 2
BUILD_STEPS = {
    ORIGINAL: 0,
    PREVIOUS_CUSTOM: ORANGE_USER_BAR_STEPS - len(COMMAND_COLORS + COMMAND_PREVIEW + THINKING_COLORS + THINKING_WEIGHT),
    DIMMED: ORANGE_USER_BAR_STEPS - len(COMMAND_PREVIEW + THINKING_COLORS + THINKING_WEIGHT),
    COMMAND_COMPACT: ORANGE_USER_BAR_STEPS - len(THINKING_COLORS + THINKING_WEIGHT),
    THINKING_YELLOW: ORANGE_USER_BAR_STEPS - len(THINKING_WEIGHT),
    ORANGE_USER_BAR: ORANGE_USER_BAR_STEPS,
    PURPLE_USER_BAR: ORANGE_USER_BAR_STEPS + 1,
    BORDER_MUTED: ORANGE_USER_BAR_STEPS + 2,
    WRITE_COMPACT: len(REPLACEMENTS) - len(PATH_COLOR_CALLS),
    CUSTOM: len(REPLACEMENTS),
}

PATH_CHUNK = Path("dist/bundle/chunks/chunk-XGGZYFNG.js")
PATH_ORIGINAL = "e79117ae45c426c03f79c5a7495e9b6b09341d50cf8743835d021442491939a8"
PATH_CUSTOM = "d2541d5d1dd48b113531e465dd1184c712fdfa07a2858d46f1ae3f38378478f8"
PATH_REPLACEMENTS = (
    (
        'let value=rawPath||options?.emptyFallback;return value?linkPath(theme.fg("accent",shortenPath(value)),value,cwd)',
        '''let value=rawPath||options?.emptyFallback;
    // Both Gruvbox themes map bashMode to their aqua palette entry.
    const color = options?.aqua && (theme.name === "gruvbox" || theme.name === "gruvbox-light") ? "bashMode" : "accent";
    return value?linkPath(theme.fg(color,shortenPath(value)),value,cwd)''',
    ),
)


TUI_CHUNK = Path("dist/bundle/chunks/chunk-X26YOAEH.js")
TUI_ORIGINAL = "1dc7029d526f9d5e81429c9c26a691f7777f2062dcf1df06d1b6a99127fd4425"
TUI_CUSTOM = "bead252fef335d14c34e71d2bfc3aa544d5fd683be28502fbe53c4787c0340ff"
FOCUS_REPLACEMENTS = (
    ("showHardwareCursor=!1;clearOnShrink", "showHardwareCursor=!1;terminalFocused=!0;clearOnShrink"),
    (r'this.afterTerminalStart(),this.terminal.hideCursor()',
     r'this.afterTerminalStart(),this.terminal.hideCursor(),this.terminal.write("\x1B[?1004h")'),
    (r'this.beforeTerminalStop(options),this.terminal.showCursor()',
     r'this.terminal.write("\x1B[?1004l"),this.beforeTerminalStop(options),this.terminal.showCursor()'),
    (r'getExitRestorePrefix(){return`${this.terminalColorSchemeNotificationsEnabled?',
     r'getExitRestorePrefix(){return`\x1B[?1004l${this.terminalColorSchemeNotificationsEnabled?'),
    ("handleTerminalInput(data){if(this.consumeTerminalColorResponse(data)",
     r'handleTerminalInput(data){const hasFocus=data==="\x1B[I",isFocusReport=hasFocus||data==="\x1B[O";'
     "if(isFocusReport&&this.terminalFocused!==hasFocus){this.terminalFocused=hasFocus;"
     "if(!hasFocus)this.terminal.hideCursor();this.requestRender()}"
     "if(this.consumeTerminalColorResponse(data)"),
    ("data=current}if(this.consumeCellSizeResponse(data))", "data=current}if(isFocusReport||this.consumeCellSizeResponse(data))"),
    (r'buffer+=this.getShowHardwareCursor()?"\x1B[?25h"', r'buffer+=this.terminalFocused&&this.getShowHardwareCursor()?"\x1B[?25h"'),
    ("this.getShowHardwareCursor()?this.terminal.showCursor()", "this.terminalFocused&&this.getShowHardwareCursor()?this.terminal.showCursor()"),
    (r'\x1B[?1002h\x1B[?1004h\x1B[?1006h', r'\x1B[?1002h\x1B[?1006h'),
    (r'\x1B[?1003h\x1B[?1004h\x1B[?1006h', r'\x1B[?1003h\x1B[?1006h'),
    (r'\x1B[?1006l\x1B[?1004l\x1B[?1003l', r'\x1B[?1006l\x1B[?1003l'),
)


# Each supported npm build maps its three bundles to (chunk, replacements, checksum -> applied steps, original, custom).
# 1.6.0 also accepts the partially patched checksums of earlier script revisions.
BUILDS = {
    "1.6.0": (
        (CHUNK, REPLACEMENTS, BUILD_STEPS, ORIGINAL, CUSTOM),
        (PATH_CHUNK, PATH_REPLACEMENTS, {PATH_ORIGINAL: 0, PATH_CUSTOM: len(PATH_REPLACEMENTS)}, PATH_ORIGINAL, PATH_CUSTOM),
        (TUI_CHUNK, FOCUS_REPLACEMENTS, {TUI_ORIGINAL: 0, TUI_CUSTOM: len(FOCUS_REPLACEMENTS)}, TUI_ORIGINAL, TUI_CUSTOM),
    ),
}


def add_build(version, *bundles):
    BUILDS[version] = tuple(
        (Path("dist/bundle/chunks") / chunk, replacements, {original: 0, custom: len(replacements)}, original, custom)
        for chunk, replacements, original, custom in bundles
    )


add_build(
    "1.6.1",
    ("chunk-ORY5MLDF.js", REPLACEMENTS,
     "969756eea20f331cfde2aed70ecd1deb4c78df5ac678715180d0ce4a5d65093e",
     "575e02c9d00e46961a915704c0a932a1db09a7431062a4301785bf77b6f8548b"),
    ("chunk-ESCXDUHA.js", PATH_REPLACEMENTS,
     "02f71c706a895d8884ddba80a3769b1882eecfbae3055c7537da3e8e0be8f02c",
     "30d3c3776e09b9419aa234065c6cc7af2070b4ef053786df566bf80a05e1f376"),
    ("chunk-GH2VPQ2P.js", FOCUS_REPLACEMENTS,
     "e2b79bd7410b1b9e99e64dbdbe8d8c951e2eb91f22dd616b89a8d780221937ed",
     "e77be136641ac83cb69572f9dc0868aa41d3bcc538c648849ddbf6fff1c32320"),
)
add_build(
    "1.7.0",
    ("chunk-Q6QBNASS.js", REPLACEMENTS,
     "d4a719850db037494812e37ee19f73e61fd141a67d7e7e5149a4bf137a24a00e",
     "10d43415ca4268536ec080e44003e6559ad0df7663e65f1d65a6feb38064cfb5"),
    ("chunk-G5K7SYL7.js", PATH_REPLACEMENTS,
     "4715a39fdd87adcd62a5761de46a30a699ee52b823a61f1160dd23d0dd5f200a",
     "ee762ddf17d17c756bbafc547f13c907543f36fda702c9973c32aedf987ac5b4"),
    ("chunk-V7D5E4XS.js", FOCUS_REPLACEMENTS,
     "7cfce7f2688f8e85001e2e1b981899904384de9dcfd3352f6aa3102d46027427",
     "bea8f47ab2e983757dac2b3ac9ac77e0134170119e7951057924550e2230a69a"),
)


# Discovery matches each group by its anchors. These are the module-level names that the inserted code uses but
# no anchor contains; an unpinned chunk must already reference them, or the patched code would fail at run time.
GROUPS = (
    ("transcript", REPLACEMENTS, ("Text", "MouseRegion", "truncateToWidth", "keyText", "formatToolCallWithArgs")),
    ("path color", PATH_REPLACEMENTS, ()),
    ("terminal focus", FOCUS_REPLACEMENTS, ()),
)
# Written by --undo and removed by a manual apply; the startup extension (--auto) leaves the UI alone while it exists.
UNDONE = Path(__file__).resolve().with_name(".ui-patch-undone")


def apply_all(data, pairs):
    """Apply replacements in order, or return None if any anchor is missing or ambiguous."""
    for before, after in pairs:
        if data.count(before.encode()) != 1:
            return None
        data = data.replace(before.encode(), after.encode())
    return data


def progress(data, pairs):
    """Apply replacements in order until an anchor is missing or ambiguous; return the bytes and that step."""
    for step, (before, after) in enumerate(pairs):
        if data.count(before.encode()) != 1:
            return data, step
        data = data.replace(before.encode(), after.encode())
    return data, len(pairs)


def matched_prefix(data, anchor):
    """Length of the longest prefix of anchor that occurs in data."""
    anchor = anchor.encode()
    low, high = 0, len(anchor)
    while low < high:  # Every prefix of a present prefix is present, so the length can be bisected.
        middle = (low + high + 1) // 2
        low, high = (middle, high) if anchor[:middle] in data else (low, middle - 1)
    return low


def closest(data, anchor):
    """Describe where the longest prefix of anchor occurs in data, with the code that follows it there."""
    length = matched_prefix(data, anchor)
    if length < 16:
        return "nothing similar"
    start = data.find(anchor.encode()[:length])
    found = data[start : start + length + 100].decode(errors="replace")
    return f"the first {length} of {len(anchor.encode())} bytes match, then the code reads:\n    {found}"


def diagnose(label, replacements, chunks):
    """Explain why a group matched no chunk, from the chunk and direction where it got furthest."""
    reverse = [(after, before) for before, after in reversed(replacements)]
    attempts = []
    for chunk, data in chunks:
        for pairs in (replacements, reverse):
            reached, step = progress(data, pairs)
            # Rank by steps applied, then by how much of the failing anchor is present.
            near = matched_prefix(reached, pairs[step][0]) if step < len(pairs) else 0
            attempts.append(((step, near), reached, step, chunk, pairs is reverse))
    _, reached, step, chunk, undo = max(attempts, key=lambda attempt: attempt[0])
    if step == len(replacements):
        return f"It applies to {chunk.name}, but reversing it does not restore the same bytes."
    where = f"the '{label}' patch, step {step + 1} of {len(replacements)}, in {chunk.name}"
    anchor = reverse[step][0] if undo else replacements[step][0]
    count = reached.count(anchor.encode())
    if count > 1:
        return f"The anchor of {where} occurs {count} times:\n    {anchor}"
    state = "patched" if undo else "unpatched"
    return f"The anchor of {where} ({state}) is missing:\n    {anchor}\n  Closest: {closest(reached, anchor)}"


def discover_build(parser, package):
    """Find the bundles for an unpinned Pi version by their anchors.

    Each replacement group must apply cleanly to exactly one chunk, either forward (unpatched) or in reverse
    (already patched), and the opposite direction must restore the exact bytes, so a patch applied now can
    later be recognised and undone. The checksums come from that simulation, so the rest of the script
    treats the result like a pinned build.
    """
    chunks = [(chunk, chunk.read_bytes()) for chunk in sorted((package / "dist/bundle/chunks").glob("*.js"))]
    build = []
    for label, replacements, names in GROUPS:
        reverse = [(after, before) for before, after in reversed(replacements)]
        found = []
        for chunk, data in chunks:
            if replacements[0][0].encode() not in data and replacements[-1][1].encode() not in data:
                continue
            if (custom := apply_all(data, replacements)) is not None and apply_all(custom, reverse) == data:
                found.append((chunk, data, custom))
            elif (original := apply_all(data, reverse)) is not None and apply_all(original, replacements) == data:
                found.append((chunk, original, data))
        if not found:
            parser.error(f"The '{label}' patch needs updating for this Pi.\n{diagnose(label, replacements, chunks)}")
        if len(found) > 1:
            names_found = ", ".join(chunk.name for chunk, *_ in found)
            parser.error(f"The '{label}' patch matched several bundles ({names_found}); it needs updating.")
        chunk, original, custom = found[0]
        missing = [name for name in names if not re.search(rb"\b%s\b" % name.encode(), original)]
        if missing:
            parser.error(f"{chunk.name} lacks {', '.join(missing)}, which the '{label}' patch uses; it needs updating.")
        if any(chunk.relative_to(package) == other[0] for other in build):
            parser.error(f"Two UI patches matched {chunk.name}; the '{label}' patch needs updating.")
        original, custom = sha256(original).hexdigest(), sha256(custom).hexdigest()
        build.append((chunk.relative_to(package), replacements, {original: 0, custom: len(replacements)}, original, custom))
    return tuple(build)


def plan_patch(parser, bundle, replacements, steps_by_hash, target, undo):
    if not bundle.is_file():
        parser.error(f"Pi bundle not found at {bundle}.")
    original = bundle.read_bytes()
    current = sha256(original).hexdigest()
    if current == target:
        return None
    if current not in steps_by_hash:
        parser.error(f"Unexpected Pi bundle checksum at {bundle}. This patch targets the saved Pi npm builds.")

    steps = steps_by_hash[current]
    updated = original
    pairs = [(after, before) for before, after in reversed(replacements[:steps])] if undo else replacements[steps:]
    for before, after in pairs:
        if updated.count(before.encode()) != 1:
            parser.error(f"A UI patch anchor was missing or ambiguous in {bundle.name}.")
        updated = updated.replace(before.encode(), after.encode())
    if sha256(updated).hexdigest() != target:
        parser.error(f"The patched bundle did not match the expected checksum for {bundle.name}.")
    return bundle, original, updated


def replace_bundle(parser, bundle, original, updated):
    with tempfile.NamedTemporaryFile(dir=bundle.parent, delete=False) as stream:
        staged = Path(stream.name)
        try:
            stream.write(updated)
            stream.close()
            shutil.copymode(bundle, staged)
            current = bundle.read_bytes()
            if current == updated:
                return  # A concurrent run (another Pi starting after the same update) already wrote it.
            if current != original:
                parser.error("The installed bundle changed while applying the patch.")
            staged.replace(bundle)
        finally:
            staged.unlink(missing_ok=True)


def main():
    parser = ArgumentParser(description="Apply or reverse the compact Pi transcript patch.")
    parser.add_argument("--package-dir", type=Path, help="Pi npm package directory. Defaults to the package behind pi on PATH.")
    parser.add_argument("--undo", action="store_true", help="Restore the original bundle bytes.")
    parser.add_argument("--auto", action="store_true", help="Do nothing after --undo until the patch is applied manually.")
    args = parser.parse_args()
    if args.auto and UNDONE.exists():
        return
    package = args.package_dir
    if package is None:
        executable = shutil.which("pi")
        if not executable:
            parser.error("pi was not found on PATH. Supply --package-dir.")
        package = next(
            (parent for parent in Path(executable).resolve().parents if (parent / "dist/bundle/chunks").is_dir()), None
        )
        if package is None:
            parser.error("The Pi npm package was not found. Supply --package-dir if needed.")
    version = json.loads((package / "package.json").read_text())["version"]
    build = BUILDS.get(version) or discover_build(parser, package)
    patches = [
        plan_patch(parser, package / chunk, replacements, steps, original if args.undo else custom, args.undo)
        for chunk, replacements, steps, original, custom in build
    ]
    if args.undo:
        UNDONE.touch()
    else:
        UNDONE.unlink(missing_ok=True)
    if not any(patches):
        print("Pi already has the requested UI.")
        return
    for patch in patches:
        if patch:
            replace_bundle(parser, *patch)
    print("Restart Pi to load the updated UI.")


if __name__ == "__main__":
    main()
