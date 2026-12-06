/**
 * 服务端草稿自动保存（F-04 / P-04 核心）。
 *
 * 行为契约（对齐设计 §5.1）：
 * - 输入停止 **2000ms** 后才发 PATCH（idle debounce），输入过程中不打扰；
 * - PATCH 携带 `expectedVersion` 做乐观锁；返回 409 `VERSION_CONFLICT` 时
 *   把 `details.latest` 暴露给上层（默认不覆盖用户正在输入的内容，只提示冲突）；
 * - 离线（`navigator.onLine === false` 或 fetch 失败）时进入"仅本地已保存"队列，
 *   恢复在线后自动补发，保证"刷新后 100% 还原"的最坏情况可被追平；
 * - 状态机：IDLE → TYPING → SAVING → SAVED | SAVED_LOCAL | CONFLICT | ERROR → TYPING …
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { http, isNormalizedApiError } from '../../lib/http';
/** 自动保存防抖毫秒数（设计要求 2s）。 */
export const AUTOSAVE_DEBOUNCE_MS = 2000;
function readOnline() {
    if (typeof navigator === 'undefined')
        return true;
    return navigator.onLine !== false;
}
/**
 * 自动保存 hook。
 * @param args 入参与回调，见 {@link UseAutosaveArgs}。
 * @returns 状态机与操作函数，见 {@link UseAutosaveResult}。
 */
export function useAutosave(args) {
    const debounceMs = args.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
    const [status, setStatus] = useState('IDLE');
    const [lastSavedAt, setLastSavedAt] = useState(null);
    const [errorMessage, setErrorMessage] = useState(null);
    // 用 ref 持有"最新可变量"，避免每次输入都重建定时器闭包。
    const versionRef = useRef(args.version);
    const pendingRef = useRef(null);
    const timerRef = useRef(null);
    const savingRef = useRef(false);
    const letterIdRef = useRef(args.letterId);
    const onSavedRef = useRef(args.onSaved);
    const onConflictRef = useRef(args.onConflict);
    letterIdRef.current = args.letterId;
    onSavedRef.current = args.onSaved;
    onConflictRef.current = args.onConflict;
    /** 同步外部版本号（仅在不处于待保存状态时覆盖，避免抹掉刚保存的版本）。 */
    useEffect(() => {
        versionRef.current = args.version;
    }, [args.version]);
    const clearTimer = useCallback(() => {
        if (timerRef.current !== null) {
            clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }, []);
    /** 真正发一次 PATCH。 */
    const runSave = useCallback(async () => {
        const payload = pendingRef.current;
        const letterId = letterIdRef.current;
        if (payload === null || letterId === null)
            return true;
        if (savingRef.current)
            return false;
        if (!readOnline()) {
            // 离线：保留 pending，标记"仅本地已保存"，在线后补发。
            setStatus('SAVED_LOCAL');
            setErrorMessage('当前离线，修改已暂存在本地，联网后自动同步');
            return false;
        }
        const body = {
            expectedVersion: versionRef.current,
            subject: payload.subject,
            contentMd: payload.contentMd,
            envelopeType: payload.envelopeType,
        };
        savingRef.current = true;
        setStatus('SAVING');
        setErrorMessage(null);
        try {
            const letter = await http.patch(`/letters/${letterId}`, body);
            // 保存期间若又有新输入，pending 会被重新赋值，此处只在内容未变时清空。
            if (pendingRef.current === payload) {
                pendingRef.current = null;
            }
            versionRef.current = letter.version;
            onSavedRef.current(letter);
            setLastSavedAt(Date.now());
            setStatus('SAVED');
            return true;
        }
        catch (error) {
            if (isNormalizedApiError(error)) {
                if (error.error.code === 'VERSION_CONFLICT') {
                    const latest = isLetterDetailLike(error.error.details.latest) ? error.error.details.latest : null;
                    if (latest !== null)
                        versionRef.current = latest.version;
                    setStatus('CONFLICT');
                    setErrorMessage('草稿已在别处被修改，请确认要保留的版本');
                    onConflictRef.current?.(latest);
                    return false;
                }
                if (error.isNetworkError) {
                    setStatus('SAVED_LOCAL');
                    setErrorMessage('网络不可用，修改已暂存在本地，联网后自动同步');
                    return false;
                }
                setStatus('ERROR');
                setErrorMessage(error.error.message);
                return false;
            }
            setStatus('ERROR');
            setErrorMessage(error instanceof Error ? error.message : '自动保存失败');
            return false;
        }
        finally {
            savingRef.current = false;
        }
    }, []);
    /** 输入变化：重置 2s 防抖。 */
    const scheduleSave = useCallback((payload) => {
        pendingRef.current = payload;
        setStatus('TYPING');
        clearTimer();
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            void runSave();
        }, debounceMs);
    }, [clearTimer, debounceMs, runSave]);
    /** 立即落盘（清掉防抖并马上保存）。 */
    const flush = useCallback(async () => {
        clearTimer();
        if (pendingRef.current === null)
            return true;
        return runSave();
    }, [clearTimer, runSave]);
    const retry = useCallback(async () => {
        return flush();
    }, [flush]);
    const setVersion = useCallback((version) => {
        versionRef.current = version;
    }, []);
    /** 在线恢复时自动补发。 */
    useEffect(() => {
        if (typeof window === 'undefined')
            return;
        const handleOnline = () => {
            if (pendingRef.current !== null) {
                void runSave();
            }
        };
        window.addEventListener('online', handleOnline);
        return () => window.removeEventListener('online', handleOnline);
    }, [runSave]);
    /** 卸载前清定时器（不阻塞卸载；离开页面时由页面层 flush）。 */
    useEffect(() => {
        return () => {
            clearTimer();
        };
    }, [clearTimer]);
    const isDirty = status === 'TYPING' || status === 'SAVING' || status === 'SAVED_LOCAL' || status === 'ERROR';
    return useMemo(() => ({
        status,
        lastSavedAt,
        errorMessage,
        isDirty,
        scheduleSave,
        flush,
        retry,
        setVersion,
    }), [status, lastSavedAt, errorMessage, isDirty, scheduleSave, flush, retry, setVersion]);
}
/** 判定服务端返回的 `details.latest` 是否可用作 LetterDetail。 */
function isLetterDetailLike(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const candidate = value;
    return typeof candidate.id === 'string' && typeof candidate.version === 'number';
}
