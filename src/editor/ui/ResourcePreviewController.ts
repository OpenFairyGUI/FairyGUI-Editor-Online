import { findResource } from "../commands/AuthoringTransactionSupport";
import { parseMovieClipJta, type MovieClipJta } from "../commands/MovieClipJtaCodec";
import {
    createLayaSpineSkeletonInstance,
    createSpineTempletFromBundle,
    resolveUamSpineBundle,
    type LoadedSpineTempletHandle,
} from "../runtime/SpineRuntimeLoader";
import type {
    ProjectSnapshotComponent,
    ProjectSnapshotPackage,
    ProjectSnapshotResource,
} from "../model/ProjectSnapshot";
import { disposePopupMenu, setOverflowText } from "./EditorFormControls";

export class ResourcePreviewController {
    private readonly desc: fgui.GTextField;
    private readonly playButton: fgui.GButton;
    private readonly optionButton: fgui.GObject;
    private readonly host = new fgui.GComponent();
    private readonly loader = new fgui.GLoader();
    private active: { packageId: string; resourceId: string } | null = null;
    private movieClip: MovieClipJta | null = null;
    private frameIndex = 0;
    private frameDirection: 1 | -1 = 1;
    private repeated = false;
    private timer: number | null = null;
    private audio: HTMLAudioElement | null = null;
    private urls: string[] = [];
    private readonly externalUrls = new Map<string, number>();
    private componentPreview: fgui.GObject | null = null;
    private spineHandle: LoadedSpineTempletHandle | null = null;
    private spineSkeleton: ReturnType<typeof createLayaSpineSkeletonInstance> | null = null;
    private spineAnimation = "";
    private spineSkin = "";
    private spinePlaying = false;
    private spineLabel = "";
    private optionsMenu: fgui.PopupMenu | null = null;
    private componentRevision = 0;
    private activeComponent: {
        projectId: string;
        pkg: ProjectSnapshotPackage;
        component: ProjectSnapshotComponent;
    } | null = null;
    private readonly onDocumentVisibilityChange = (): void => {
        if (!this.movieClip) return;
        if (typeof document !== "undefined" && document.hidden) {
            if (this.timer !== null) {
                window.clearTimeout(this.timer);
                this.timer = null;
            }
            return;
        }
        if (this.timer === null) {
            this.scheduleMovieClipFrame();
        }
    };

    constructor(
        private readonly panel: fgui.GComponent,
        private readonly getWorkingProject: () => unknown,
        private readonly createComponentPreview: (
            projectId: string,
            packageName: string,
            componentName: string,
        ) => Promise<fgui.GObject | null>,
        private readonly getComponentPreviewEnabled: () => boolean,
        private readonly setComponentPreviewEnabled: (enabled: boolean) => void,
        private readonly setDebugAttribute: (name: string, value: string) => void,
        private readonly setStatus: (message: string) => void,
    ) {
        this.desc = panel.getChild("desc").asTextField;
        this.playButton = panel.getChild("play").asButton;
        this.optionButton = panel.getChild("option");
        const holder = panel.getChild("holder");
        this.host.name = "resourcePreviewHost";
        this.host.touchable = false;
        this.host.setXY(holder.x, holder.y);
        this.host.setSize(holder.width, holder.height);
        this.host.addRelation(holder, fgui.RelationType.Left_Left);
        this.host.addRelation(holder, fgui.RelationType.Top_Top);
        this.host.addRelation(holder, fgui.RelationType.Size);
        this.host.on(fgui.Events.SIZE_CHANGED, this, this.renderCurrent);
        this.loader.name = "resourcePreviewLoader";
        this.loader.touchable = false;
        this.loader.fill = fgui.LoaderFillType.Scale;
        this.loader.shrinkOnly = true;
        this.loader.align = "center";
        this.loader.verticalAlign = "middle";
        this.host.addChild(this.loader);
        this.host.visible = false;
        panel.addChild(this.host);
        this.optionButton.asButton.onClick(this, this.showOptionsMenu);
        if (typeof document !== "undefined") {
            document.addEventListener("visibilitychange", this.onDocumentVisibilityChange);
        }
    }

    matches(packageId: string, resourceId: string): boolean {
        return this.active?.packageId === packageId && this.active.resourceId === resourceId;
    }

    show(packageId: string, resource: ProjectSnapshotResource): void {
        this.resetMedia();
        this.activeComponent = null;
        this.active = { packageId, resourceId: resource.id };
        this.playButton.visible = false;
        this.playButton.selected = false;
        this.optionButton.visible = false;
        this.host.visible = false;

        const workingProject = this.getWorkingProject();
        const liveResource = findResource(workingProject, { packageId, resourceId: resource.id });
        const bytes = liveResource?.sourceBytes;
        const dimensions = liveResource?.dimensions;
        const size = this.formatSize(
            resource.width ?? dimensions?.width,
            resource.height ?? dimensions?.height,
        );
        const label = `${resource.name || resource.id}${size ? ` ${size}` : ""}`;

        try {
            if (resource.type === "SpineResource") {
                this.showSpine(workingProject, packageId, resource, label);
                return;
            }
            if (resource.type === "MovieClipResource" && bytes instanceof Uint8Array) {
                this.showMovieClip(bytes);
                setOverflowText(this.desc, `${label} · 动画 · ${this.movieClip?.frames.length || 0} 帧`);
            } else if (resource.type === "FontResource") {
                const fontProps = (
                    liveResource?.font && typeof liveResource.font === "object"
                        ? liveResource.font
                        : liveResource?.metadata
                ) as { textureId?: unknown } | null | undefined;
                const textureId = String(fontProps?.textureId || "");
                const texture = textureId
                    ? findResource(workingProject, { packageId, resourceId: textureId })
                    : null;
                if (!(texture?.sourceBytes instanceof Uint8Array)) throw new Error("位图字体贴图不可用");
                this.showImage(texture.sourceBytes, texture.fileName || "");
                setOverflowText(this.desc, `${label} · 位图字体`);
            } else if (resource.type === "SoundResource" && bytes instanceof Uint8Array) {
                this.showSound(bytes, resource.fileName);
                setOverflowText(this.desc, `${label} · 声音`);
            } else if (bytes instanceof Uint8Array && this.showImage(bytes, resource.fileName)) {
                setOverflowText(this.desc, `${label} · ${resource.type === "ImageResource" ? "图片" : resource.type}`);
            } else {
                throw new Error("当前资源暂无可用预览数据");
            }
            this.setDebugAttribute(
                "data-fairy-editor-resource-preview",
                `${resource.type}:${packageId}/${resource.id}`,
            );
            this.setStatus(`正在预览资源：${resource.name || resource.id}。`);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.resetMedia();
            this.host.visible = false;
            this.playButton.visible = false;
            setOverflowText(this.desc, `${label} · 预览不可用`);
            this.setDebugAttribute("data-fairy-editor-resource-preview", `unavailable:${packageId}/${resource.id}`);
            this.setStatus(`资源预览不可用：${message}。`);
        }
    }

    showComponent(
        projectId: string,
        pkg: ProjectSnapshotPackage,
        component: ProjectSnapshotComponent,
    ): void {
        this.resetMedia();
        this.activeComponent = { projectId, pkg, component };
        const revision = this.componentRevision;
        this.active = { packageId: pkg.id, resourceId: component.id };
        this.playButton.visible = false;
        this.optionButton.visible = true;
        this.optionButton.tooltips = this.getComponentPreviewEnabled() ? "关闭组件缩略预览" : "开启组件缩略预览";
        this.host.visible = false;
        setOverflowText(this.desc, `${pkg.name}/${component.name} ${component.width}x${component.height}`);
        this.setDebugAttribute("data-fairy-editor-resource-preview", `Component:${pkg.id}/${component.id}`);
        this.setStatus(`正在预览组件：${component.name || component.id}。`);
        if (!this.getComponentPreviewEnabled()) {
            setOverflowText(this.desc, `${pkg.name}/${component.name} ${component.width}x${component.height} · 已关闭预览`);
            return;
        }
        void this.createComponentPreview(projectId, pkg.name, component.name).then((preview) => {
            if (
                !preview
                || revision !== this.componentRevision
                || !this.matches(pkg.id, component.id)
            ) {
                preview?.dispose();
                if (!preview && revision === this.componentRevision) {
                    setOverflowText(this.desc, `${pkg.name}/${component.name} ${component.width}x${component.height} · 需先发布后预览`);
                }
                return;
            }
            if (preview.width <= 0 || preview.height <= 0) {
                preview.setSize(Math.max(1, component.width), Math.max(1, component.height));
            }
            preview.setPivot(0, 0, false);
            preview.touchable = false;
            this.componentPreview = preview;
            this.loader.visible = false;
            this.host.addChild(preview);
            this.host.visible = true;
            this.renderCurrent();
        });
    }

    hasActiveAnimation(): boolean {
        if (typeof document !== "undefined" && document.hidden) return false;
        return Boolean(this.movieClip || (this.spineSkeleton && this.spinePlaying));
    }

    play(): boolean {
        if (this.spineSkeleton && this.spineHandle) {
            if (this.spineHandle.animations.length === 0) return true;
            if (this.spinePlaying) {
                this.spineSkeleton.paused();
                this.spinePlaying = false;
                this.playButton.selected = false;
            } else {
                const animName = this.spineAnimation || this.spineHandle.animations[0];
                if (this.spineAnimation === animName) {
                    this.spineSkeleton.resume();
                } else {
                    this.spineAnimation = animName;
                    this.spineSkeleton.play(animName, true, true);
                }
                this.spinePlaying = true;
                this.playButton.selected = true;
            }
            this.updateSpineSummary();
            return true;
        }
        if (!this.audio) return false;
        if (!this.audio.paused) {
            this.audio.pause();
            this.playButton.selected = false;
            return true;
        }
        void this.audio.play().then(() => {
            this.playButton.selected = true;
        }).catch((error) => {
            this.playButton.selected = false;
            this.setStatus(`声音预览播放失败：${error instanceof Error ? error.message : String(error)}。`);
        });
        return true;
    }

    openWithBrowser(packageId: string, resource: ProjectSnapshotResource): boolean {
        const liveResource = findResource(this.getWorkingProject(), { packageId, resourceId: resource.id });
        if (!(liveResource?.sourceBytes instanceof Uint8Array)) {
            this.setStatus(`无法在浏览器中打开资源：${resource.name || resource.id} 尚未加载二进制数据。`);
            return false;
        }
        const mimeType = resource.type === "SoundResource"
            ? detectSoundMimeType(liveResource.sourceBytes, resource.fileName)
            : detectImageMimeType(liveResource.sourceBytes, resource.fileName);
        const url = URL.createObjectURL(new Blob(
            [new Uint8Array(liveResource.sourceBytes)],
            { type: mimeType || "application/octet-stream" },
        ));
        const opened = window.open(url, "_blank");
        if (!opened) {
            URL.revokeObjectURL(url);
            this.setStatus("浏览器拦截了资源预览弹窗，请允许弹出窗口后重试。");
            return false;
        }
        opened.opener = null;
        const timer = window.setTimeout(() => {
            URL.revokeObjectURL(url);
            this.externalUrls.delete(url);
        }, 60_000);
        this.externalUrls.set(url, timer);
        this.setStatus(`已在新标签页打开资源：${resource.name || resource.id}。`);
        return true;
    }

    clear(): void {
        this.active = null;
        this.activeComponent = null;
        this.resetMedia();
        this.host.visible = false;
        this.playButton.visible = false;
        this.playButton.selected = false;
        this.optionButton.visible = true;
        this.setDebugAttribute("data-fairy-editor-resource-preview", "none");
    }

    dispose(): void {
        if (typeof document !== "undefined") {
            document.removeEventListener("visibilitychange", this.onDocumentVisibilityChange);
        }
        this.clear();
        for (const [url, timer] of this.externalUrls) {
            window.clearTimeout(timer);
            URL.revokeObjectURL(url);
        }
        this.externalUrls.clear();
        this.host.off(fgui.Events.SIZE_CHANGED, this, this.renderCurrent);
        this.optionButton.asButton.offClick(this, this.showOptionsMenu);
        disposePopupMenu(this.optionsMenu);
        this.optionsMenu = null;
        this.host.removeFromParent();
        this.host.dispose();
    }

    private showImage(bytes: Uint8Array, fileName: string): boolean {
        const mimeType = detectImageMimeType(bytes, fileName);
        if (!mimeType) return false;
        this.loader.url = this.createUrl(bytes, mimeType);
        this.host.visible = true;
        this.renderCurrent();
        return true;
    }

    refreshComponentPreview(): void {
        if (!this.activeComponent) return;
        const { projectId, pkg, component } = this.activeComponent;
        this.showComponent(projectId, pkg, component);
    }

    private toggleComponentPreview(): void {
        const enabled = !this.getComponentPreviewEnabled();
        this.setComponentPreviewEnabled(enabled);
        this.refreshComponentPreview();
    }

    private showOptionsMenu(): void {
        disposePopupMenu(this.optionsMenu);
        if (this.spineHandle && this.spineSkeleton) {
            const menu = new fgui.PopupMenu();
            const handle = this.spineHandle;
            if (handle.animations.length > 0) {
                for (let index = 0; index < handle.animations.length; index += 1) {
                    const animName = handle.animations[index];
                    const item = menu.addItem(`动画：${animName}`, () => this.selectSpineAnimation(animName));
                    item.name = `resourcePreviewSpineAnim_${index}`;
                    menu.setItemCheckable(item.name, true);
                    menu.setItemChecked(item.name, this.spineAnimation === animName);
                }
            }
            if (handle.skins.length > 1) {
                if (handle.animations.length > 0) menu.addSeperator();
                for (let index = 0; index < handle.skins.length; index += 1) {
                    const skinName = handle.skins[index];
                    const item = menu.addItem(`皮肤：${skinName}`, () => this.selectSpineSkin(skinName));
                    item.name = `resourcePreviewSpineSkin_${index}`;
                    menu.setItemCheckable(item.name, true);
                    menu.setItemChecked(item.name, this.spineSkin === skinName);
                }
            }
            this.optionsMenu = menu;
            menu.show(this.optionButton);
            return;
        }
        const menu = new fgui.PopupMenu();
        const item = menu.addItem("组件缩略图", this.toggleComponentPreview.bind(this));
        item.name = "resourcePreviewComponentThumbnail";
        menu.setItemCheckable(item.name, true);
        menu.setItemChecked(item.name, this.getComponentPreviewEnabled());
        this.optionsMenu = menu;
        menu.show(this.optionButton);
    }

    private showSpine(
        workingProject: unknown,
        packageId: string,
        resource: ProjectSnapshotResource,
        label: string,
    ): void {
        const resolved = resolveUamSpineBundle(workingProject, packageId, resource.id);
        if (resolved.ok === false) {
            setOverflowText(this.desc, `${label} · 预览不可用`);
            this.setDebugAttribute("data-fairy-editor-resource-preview", `unavailable:${packageId}/${resource.id}`);
            this.setStatus(`Spine 预览不可用：${resolved.reason}`);
            return;
        }

        const revision = this.componentRevision;
        this.spineLabel = label;
        setOverflowText(this.desc, `${label} · 正在加载 Spine ${resolved.bundle.version.rawVersion}…`);
        this.setStatus(`正在按需加载 Spine ${resolved.bundle.version.runtimeVersion} 运行时并解析 ${resource.name || resource.id}…`);

        void createSpineTempletFromBundle(resolved.bundle).then((handle) => {
            if (revision !== this.componentRevision || !this.matches(packageId, resource.id)) {
                handle.dispose();
                return;
            }
            const skeleton = createLayaSpineSkeletonInstance(handle.templet);
            this.spineHandle = handle;
            this.spineSkeleton = skeleton;
            this.spineSkin = handle.skins[0] || "";
            if (this.spineSkin) {
                skeleton.showSkinByName(this.spineSkin);
            } else {
                skeleton.showSkinByIndex(0);
            }
            if (handle.animations.length > 0) {
                this.spineAnimation = handle.animations[0];
                this.spinePlaying = true;
                skeleton.play(this.spineAnimation, true, true);
                this.playButton.visible = true;
                this.playButton.selected = true;
            } else {
                this.spineAnimation = "";
                this.spinePlaying = false;
                skeleton.stop();
                this.playButton.visible = false;
                this.playButton.selected = false;
            }
            this.optionButton.visible = handle.animations.length > 0 || handle.skins.length > 1;
            this.optionButton.tooltips = "切换 Spine 动画或皮肤";
            this.loader.visible = false;
            this.host.displayObject.addChild(skeleton);
            this.host.visible = true;
            this.renderCurrent();
            this.updateSpineSummary();
            this.setDebugAttribute(
                "data-fairy-editor-resource-preview",
                `SpineResource:${packageId}/${resource.id}:${handle.version.rawVersion}:${this.spineAnimation || "setup"}`,
            );
            this.setStatus(
                `正在预览 Spine ${handle.version.rawVersion} 骨骼：${resource.name || resource.id}（${handle.animations.length} 个动画）。`,
            );
        }).catch((error) => {
            if (revision !== this.componentRevision || !this.matches(packageId, resource.id)) return;
            const message = error instanceof Error ? error.message : String(error);
            this.resetMedia();
            this.host.visible = false;
            this.playButton.visible = false;
            this.optionButton.visible = false;
            setOverflowText(this.desc, `${label} · 预览不可用`);
            this.setDebugAttribute("data-fairy-editor-resource-preview", `unavailable:${packageId}/${resource.id}`);
            this.setStatus(`Spine 预览失败：${message}`);
        });
    }

    private selectSpineAnimation(name: string): void {
        if (!this.spineSkeleton || !this.spineHandle) return;
        this.spineAnimation = name;
        this.spinePlaying = true;
        this.spineSkeleton.play(name, true, true);
        this.playButton.visible = true;
        this.playButton.selected = true;
        this.updateSpineSummary();
        if (this.active) {
            this.setDebugAttribute(
                "data-fairy-editor-resource-preview",
                `SpineResource:${this.active.packageId}/${this.active.resourceId}:${this.spineHandle.version.rawVersion}:${name}`,
            );
        }
        this.setStatus(`已切换 Spine 动画：${name}。`);
    }

    private selectSpineSkin(skinName: string): void {
        if (!this.spineSkeleton || !this.spineHandle) return;
        this.spineSkin = skinName;
        this.spineSkeleton.showSkinByName(skinName);
        this.updateSpineSummary();
        this.setStatus(`已切换 Spine 皮肤：${skinName}。`);
    }

    private updateSpineSummary(): void {
        if (!this.spineHandle) return;
        const animPart = this.spineAnimation
            ? `${this.spineAnimation}${this.spinePlaying ? "" : " (暂停)"}`
            : "Setup";
        const skinPart = this.spineSkin && this.spineHandle.skins.length > 1 ? ` · ${this.spineSkin}` : "";
        setOverflowText(
            this.desc,
            `${this.spineLabel} · Spine ${this.spineHandle.version.rawVersion} · ${animPart}${skinPart}`,
        );
    }

    private showSound(bytes: Uint8Array, fileName: string): void {
        const mimeType = detectSoundMimeType(bytes, fileName);
        if (!mimeType) throw new Error("unsupported sound format");
        const audio = new Audio(this.createUrl(bytes, mimeType));
        audio.preload = "metadata";
        audio.onended = () => { this.playButton.selected = false; };
        this.audio = audio;
        this.playButton.visible = true;
    }

    private showMovieClip(bytes: Uint8Array): void {
        const movieClip = parseMovieClipJta(bytes);
        if (movieClip.frames.length === 0) throw new Error("MovieClip JTA has no frames");
        this.movieClip = movieClip;
        this.urls = movieClip.textures.map((texture) => {
            if (texture.byteLength === 0) return "";
            const mimeType = detectImageMimeType(texture, "");
            return mimeType ? this.createUrl(texture, mimeType) : "";
        });
        this.prewarmMovieClipFrameTextures(this.urls);
        this.host.visible = true;
        this.renderMovieClipFrame();
        this.scheduleMovieClipFrame();
    }

    private prewarmMovieClipFrameTextures(urls: readonly string[]): void {
        if (
            typeof fgui === "undefined"
            || typeof fgui.AssetProxy?.inst?.load !== "function"
            || typeof Laya === "undefined"
            || !Laya.Loader?.IMAGE
        ) {
            return;
        }
        for (const url of new Set(urls)) {
            if (!url) continue;
            if (Laya.loader?.getRes?.(url, Laya.Loader.IMAGE)) continue;
            try {
                void Promise.resolve(fgui.AssetProxy.inst.load(url, Laya.Loader.IMAGE)).catch(() => null);
            } catch {
                // Ignore prewarm failures; GLoader will still handle fallback on demand.
            }
        }
    }

    private renderCurrent(): void {
        if (!this.host.visible) return;
        if (this.spineSkeleton && this.spineHandle) {
            const spineComp = (this.spineSkeleton as unknown as {
                _spineComponent?: { rect?: { x: number; y: number; z: number; w: number } };
            })._spineComponent;
            const rect = spineComp?.rect;
            const minX = rect && Number.isFinite(rect.x) ? rect.x : 0;
            const minY = rect && Number.isFinite(rect.y) ? rect.y : 0;
            const rectWidth = rect && Number.isFinite(rect.z - rect.x) ? rect.z - rect.x : 0;
            const rectHeight = rect && Number.isFinite(rect.w - rect.y) ? rect.w - rect.y : 0;
            const boxWidth = Math.max(1, rectWidth || this.spineHandle.width || 128);
            const boxHeight = Math.max(1, rectHeight || this.spineHandle.height || 128);
            const padding = 12;
            const availableWidth = Math.max(16, this.host.width - padding * 2);
            const availableHeight = Math.max(16, this.host.height - padding * 2);
            const scale = Math.min(1, availableWidth / boxWidth, availableHeight / boxHeight);
            this.spineSkeleton.scale(scale, scale);
            this.spineSkeleton.pos(
                (this.host.width - boxWidth * scale) / 2 - minX * scale,
                (this.host.height - boxHeight * scale) / 2 - minY * scale,
            );
            return;
        }
        if (this.componentPreview) {
            const scale = Math.min(
                1,
                this.host.width / Math.max(1, this.componentPreview.width),
                this.host.height / Math.max(1, this.componentPreview.height),
            );
            this.componentPreview.setScale(scale, scale);
            this.componentPreview.setXY(
                (this.host.width - this.componentPreview.width * scale) / 2,
                (this.host.height - this.componentPreview.height * scale) / 2,
            );
            return;
        }
        if (this.movieClip) {
            this.renderMovieClipFrame();
            return;
        }
        this.loader.setXY(0, 0);
        this.loader.setSize(this.host.width, this.host.height);
    }

    private renderMovieClipFrame(): void {
        const movieClip = this.movieClip;
        const frame = movieClip?.frames[this.frameIndex];
        if (!movieClip || !frame) return;
        const scale = Math.min(
            1,
            this.host.width / Math.max(1, movieClip.boundsWidth),
            this.host.height / Math.max(1, movieClip.boundsHeight),
        );
        this.loader.setXY(
            (this.host.width - movieClip.boundsWidth * scale) / 2 + (frame.rectX - movieClip.boundsX) * scale,
            (this.host.height - movieClip.boundsHeight * scale) / 2 + (frame.rectY - movieClip.boundsY) * scale,
        );
        this.loader.setSize(Math.max(1, frame.rectWidth * scale), Math.max(1, frame.rectHeight * scale));
        this.loader.url = frame.textureIndex >= 0 ? this.urls[frame.textureIndex] || "" : "";
        this.loader.visible = Boolean(this.loader.url && frame.rectWidth > 0 && frame.rectHeight > 0);
        this.setDebugAttribute(
            "data-fairy-editor-resource-preview-frame",
            `${this.frameIndex + 1}/${movieClip.frames.length}`,
        );
    }

    private scheduleMovieClipFrame(): void {
        if (this.timer !== null) {
            window.clearTimeout(this.timer);
            this.timer = null;
        }
        const movieClip = this.movieClip;
        if (!movieClip) return;
        if (typeof document !== "undefined" && document.hidden) return;
        const frame = movieClip.frames[this.frameIndex];
        const delayUnits = Math.max(
            1,
            movieClip.speed + frame.delay + (this.frameIndex === 0 && this.repeated ? movieClip.repeatDelay : 0),
        );
        this.timer = window.setTimeout(() => {
            this.timer = null;
            if (!this.movieClip) return;
            if (typeof document !== "undefined" && document.hidden) return;
            if (movieClip.swing) {
                let next = this.frameIndex + this.frameDirection;
                if (next >= movieClip.frames.length) {
                    this.frameDirection = -1;
                    next = Math.max(0, movieClip.frames.length - 2);
                    this.repeated = true;
                } else if (next < 0) {
                    this.frameDirection = 1;
                    next = Math.min(1, movieClip.frames.length - 1);
                    this.repeated = true;
                }
                this.frameIndex = next;
            } else {
                this.frameIndex = (this.frameIndex + 1) % movieClip.frames.length;
                if (this.frameIndex === 0) this.repeated = true;
            }
            this.renderMovieClipFrame();
            this.scheduleMovieClipFrame();
        }, Math.max(1, Math.trunc(1000 / movieClip.fps * delayUnits)));
    }

    private createUrl(bytes: Uint8Array, mimeType: string): string {
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
        this.urls.push(url);
        return url;
    }

    private resetMedia(): void {
        this.componentRevision += 1;
        if (this.timer !== null) window.clearTimeout(this.timer);
        this.timer = null;
        this.loader.url = "";
        this.loader.visible = true;
        if (this.audio) {
            this.audio.pause();
            this.audio.onended = null;
            this.audio.removeAttribute("src");
            this.audio.load();
        }
        this.audio = null;
        this.componentPreview?.dispose();
        this.componentPreview = null;
        if (this.spineSkeleton) {
            this.spineSkeleton.removeSelf();
            this.spineSkeleton.destroy();
            this.spineSkeleton = null;
        }
        if (this.spineHandle) {
            this.spineHandle.dispose();
            this.spineHandle = null;
        }
        this.spineAnimation = "";
        this.spineSkin = "";
        this.spinePlaying = false;
        this.spineLabel = "";
        for (const url of new Set(this.urls)) {
            if (typeof Laya !== "undefined" && typeof Laya.loader?.clearRes === "function") {
                Laya.loader.clearRes(url);
            }
            window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
        }
        this.urls = [];
        this.movieClip = null;
        this.frameIndex = 0;
        this.frameDirection = 1;
        this.repeated = false;
    }

    private formatSize(width: number | undefined, height: number | undefined): string {
        return Number.isFinite(width) && Number.isFinite(height) ? `${width}x${height}` : "";
    }
}

export function detectImageMimeType(bytes: Uint8Array, fileName: string): string | null {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
    if (
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) return "image/webp";
    const extension = fileName.toLowerCase().match(/\.(png|jpe?g|gif|webp|svg)$/)?.[1];
    if (extension === "svg" || new TextDecoder().decode(bytes.subarray(0, 256)).includes("<svg")) return "image/svg+xml";
    return extension ? `image/${extension === "jpg" ? "jpeg" : extension}` : null;
}

export function detectSoundMimeType(bytes: Uint8Array, fileName: string): string | null {
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[8] === 0x57) return "audio/wav";
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return "audio/ogg";
    if (
        bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33
        || bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0
    ) return "audio/mpeg";
    const extension = fileName.toLowerCase().match(/\.(wav|mp3|ogg)$/)?.[1];
    return extension ? `audio/${extension === "mp3" ? "mpeg" : extension}` : null;
}
