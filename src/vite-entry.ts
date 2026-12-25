import "./Main";
import { EDITOR_RENDER_QUALITY_CONFIG } from "./editor/runtime/DisplayQuality";
import { failEditorSplash, updateEditorSplash } from "./editor/runtime/EditorSplash";

const stageConfig: Laya.IStageConfig = {
    scaleMode: "full",
    backgroundColor: "#383838",
    designWidth: 1334,
    designHeight: 750,
    alignV: "top",
    alignH: "left",
    screenMode: "none",
};

async function startEditor(): Promise<void> {
    updateEditorSplash(22, "正在初始化 WebGL 图形引擎…");
    Object.assign(Laya.PlayerConfig, { resolution: stageConfig });
    Object.assign(Laya.Config, {
        FPS: 60,
        ...EDITOR_RENDER_QUALITY_CONFIG,
        isAlpha: false,
        defaultFont: "Arial",
        defaultFontSize: 20,
    });

    await Laya.init(stageConfig);
    updateEditorSplash(42, "正在启动 FairyGUI 运行时…");

    const main = (window as any).$_main_ as (() => void) | undefined;
    if (!main) {
        throw new Error("FairyGUI editor entry $_main_ was not registered.");
    }
    main();
}

void startEditor().catch((error) => {
    console.error("[Vite] FairyGUI editor initialization failed.", error);
    const detail = error instanceof Error ? error.message : String(error);
    failEditorSplash(`编辑器启动失败：${detail}`);
});
