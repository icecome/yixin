import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 写信页图片附件：正文之外的独立上传区。
 *
 * 为什么不做正文内嵌：
 * - base64 内联与后端分块存储（CHUNK_MAX_CHARS = 20000）冲突，一张 1MB 图约 1.37M 字符；
 * - 附件需要独立的鉴权与清理策略，混进 contentHtml 后无法单独管理。
 *
 * 上传时机：选图即上传，拿到 id 暂存；寄出时随 attachmentIds 一起提交绑定。
 */
import { useCallback, useRef, useState } from 'react';
import { useUploadAttachment } from '../../features/letters/public-api';
import { readErrorMessage } from '../../lib/http';
import styles from './AttachmentPicker.module.css';
/** 单张上限：与服务端 ATTACHMENT_MAX_BYTES 默认值一致。 */
const MAX_BYTES = 2 * 1024 * 1024;
/** 与服务端 ATTACHMENT_MAX_COUNT 默认值一致。 */
const MAX_COUNT = 3;
const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
export function AttachmentPicker({ value, onChange, disabled = false }) {
    const inputRef = useRef(null);
    const upload = useUploadAttachment();
    const [error, setError] = useState(null);
    const handleFiles = useCallback(async (files) => {
        if (files === null || files.length === 0)
            return;
        setError(null);
        const room = MAX_COUNT - value.length;
        if (room <= 0) {
            setError(`最多 ${MAX_COUNT} 张图片`);
            return;
        }
        const picked = Array.from(files).slice(0, room);
        const tooLarge = picked.find((file) => file.size > MAX_BYTES);
        if (tooLarge !== undefined) {
            setError(`「${tooLarge.name}」超过 ${MAX_BYTES / 1024 / 1024}MB`);
            return;
        }
        const uploaded = [];
        for (const file of picked) {
            try {
                const result = await upload.mutateAsync(file);
                uploaded.push({ id: result.id, url: result.url, name: file.name });
            }
            catch (uploadError) {
                setError(readErrorMessage(uploadError));
                break;
            }
        }
        if (uploaded.length > 0)
            onChange([...value, ...uploaded]);
        if (inputRef.current !== null)
            inputRef.current.value = '';
    }, [onChange, upload, value]);
    const remove = useCallback((id) => {
        onChange(value.filter((item) => item.id !== id));
    }, [onChange, value]);
    return (_jsxs("div", { className: styles.wrap, children: [_jsxs("div", { className: styles.head, children: [_jsx("span", { className: styles.label, children: "\u56FE\u7247" }), _jsx("button", { type: "button", className: styles.addButton, disabled: disabled || upload.isPending || value.length >= MAX_COUNT, onClick: () => inputRef.current?.click(), children: upload.isPending ? '上传中…' : '添加图片' }), _jsxs("span", { className: styles.counter, children: [value.length, " / ", MAX_COUNT] })] }), _jsx("input", { ref: inputRef, type: "file", accept: ACCEPT, multiple: true, className: styles.fileInput, onChange: (event) => {
                    void handleFiles(event.target.files);
                } }), value.length > 0 ? (_jsx("ul", { className: styles.list, children: value.map((item) => (_jsxs("li", { className: styles.item, children: [_jsx("img", { className: styles.thumb, src: item.url, alt: item.name }), _jsx("button", { type: "button", className: styles.removeButton, "aria-label": `移除 ${item.name}`, onClick: () => remove(item.id), children: "\u79FB\u9664" })] }, item.id))) })) : null, error !== null ? (_jsx("p", { className: styles.error, role: "alert", children: error })) : null] }));
}
