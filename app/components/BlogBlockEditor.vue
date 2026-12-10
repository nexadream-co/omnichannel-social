<script setup lang="ts">
import type { DropdownMenuItem, EditorCustomHandlers, EditorSuggestionMenuItem, EditorToolbarItem } from '@nuxt/ui'
import type { Editor } from '@tiptap/vue-3'
import { mapEditorItems } from '@nuxt/ui/utils/editor'

/**
 * Block editor for articles, in the WordPress (Gutenberg) style: every paragraph, heading, list, quote or image is
 * its own block. Hover a block for its handle: "+" adds a block below, the grip drags it or opens its menu
 * (turn into, duplicate, move, delete). Typing "/" opens the block list. Selecting text shows a formatting bar.
 */
const model = defineModel<string>({ required: true })
defineProps<{ editable?: boolean }>()

const imageOpen = ref(false)
let imageEditor: Editor | null = null
let imagePos: number | null = null

// "Gambar" everywhere (toolbar, "/" list) opens our dialog instead of the browser prompt.
const handlers = {
  image: {
    canExecute: (editor: Editor) => editor.can().setImage({ src: '' }),
    execute: (editor: Editor) => {
      imageEditor = editor
      imagePos = editor.state.selection.from
      imageOpen.value = true
      return editor.chain()
    },
    isActive: (editor: Editor) => editor.isActive('image'),
    isDisabled: () => false
  }
} satisfies EditorCustomHandlers

function insertImage(image: { url: string, alt: string }) {
  if (!imageEditor) return
  const chain = imageEditor.chain().focus()
  if (imagePos != null) chain.setTextSelection(imagePos)
  chain.setImage({ src: image.url, alt: image.alt || undefined }).run()
}

const blockTypes = [
  { kind: 'paragraph', label: 'Paragraf', icon: 'i-lucide-pilcrow', description: 'Teks biasa' },
  { kind: 'heading', level: 2, label: 'Judul bagian', icon: 'i-lucide-heading-2', description: 'Subjudul utama (H2)' },
  { kind: 'heading', level: 3, label: 'Subjudul', icon: 'i-lucide-heading-3', description: 'Di bawah judul bagian (H3)' },
  { kind: 'heading', level: 4, label: 'Subjudul kecil', icon: 'i-lucide-heading-4', description: 'H4' },
  { kind: 'bulletList', label: 'Daftar', icon: 'i-lucide-list', description: 'Daftar berpoin' },
  { kind: 'orderedList', label: 'Daftar bernomor', icon: 'i-lucide-list-ordered', description: 'Langkah 1, 2, 3' },
  { kind: 'blockquote', label: 'Kutipan', icon: 'i-lucide-text-quote', description: 'Kutipan atau catatan penting' },
  { kind: 'codeBlock', label: 'Kode', icon: 'i-lucide-square-code', description: 'Potongan kode' }
] as const

const suggestionItems: EditorSuggestionMenuItem<typeof handlers>[][] = [
  [{ type: 'label', label: 'Teks' }, ...blockTypes],
  [
    { type: 'label', label: 'Sisipkan' },
    { kind: 'image', label: 'Gambar', icon: 'i-lucide-image', description: 'Unggah atau dari link' },
    { kind: 'horizontalRule', label: 'Garis pemisah', icon: 'i-lucide-separator-horizontal', description: 'Pisahkan dua bagian' }
  ]
]

const fixedToolbar: EditorToolbarItem<typeof handlers>[][] = [
  [{ 'kind': 'undo', 'icon': 'i-lucide-undo', 'aria-label': 'Urungkan', 'tooltip': { text: 'Urungkan' } }, { 'kind': 'redo', 'icon': 'i-lucide-redo', 'aria-label': 'Ulangi', 'tooltip': { text: 'Ulangi' } }],
  [{
    label: 'Jenis blok',
    icon: 'i-lucide-pilcrow',
    trailingIcon: 'i-lucide-chevron-down',
    items: blockTypes.map(({ description: _description, ...item }) => item)
  }],
  [
    { 'kind': 'mark', 'mark': 'bold', 'icon': 'i-lucide-bold', 'aria-label': 'Tebal', 'tooltip': { text: 'Tebal' } },
    { 'kind': 'mark', 'mark': 'italic', 'icon': 'i-lucide-italic', 'aria-label': 'Miring', 'tooltip': { text: 'Miring' } },
    { 'kind': 'link', 'icon': 'i-lucide-link', 'aria-label': 'Tautan', 'tooltip': { text: 'Tautan' } }
  ],
  [
    { 'kind': 'image', 'icon': 'i-lucide-image-plus', 'aria-label': 'Gambar', 'tooltip': { text: 'Gambar' } },
    { 'kind': 'horizontalRule', 'icon': 'i-lucide-separator-horizontal', 'aria-label': 'Garis pemisah', 'tooltip': { text: 'Garis pemisah' } }
  ]
]

const bubbleToolbar: EditorToolbarItem<typeof handlers>[][] = [
  [{
    label: 'Ubah jadi',
    trailingIcon: 'i-lucide-chevron-down',
    items: blockTypes.map(({ description: _description, ...item }) => item)
  }],
  [
    { 'kind': 'mark', 'mark': 'bold', 'icon': 'i-lucide-bold', 'aria-label': 'Tebal' },
    { 'kind': 'mark', 'mark': 'italic', 'icon': 'i-lucide-italic', 'aria-label': 'Miring' },
    { 'kind': 'mark', 'mark': 'underline', 'icon': 'i-lucide-underline', 'aria-label': 'Garis bawah' },
    { 'kind': 'mark', 'mark': 'strike', 'icon': 'i-lucide-strikethrough', 'aria-label': 'Coret' },
    { 'kind': 'mark', 'mark': 'code', 'icon': 'i-lucide-code', 'aria-label': 'Kode' }
  ],
  [{ 'kind': 'link', 'icon': 'i-lucide-link', 'aria-label': 'Tautan' }, { 'kind': 'clearFormatting', 'icon': 'i-lucide-remove-formatting', 'aria-label': 'Hapus format' }]
]

const selectedNode = ref<{ pos: number } | null>(null)
function blockMenu(editor: Editor): DropdownMenuItem[][] {
  const pos = selectedNode.value?.pos
  if (pos == null) return []
  return mapEditorItems(editor, [
    [{
      label: 'Ubah jadi',
      icon: 'i-lucide-repeat-2',
      children: blockTypes.map(({ description: _description, ...item }) => ({ ...item, pos }))
    }],
    [
      { kind: 'duplicate', pos, label: 'Gandakan', icon: 'i-lucide-copy' },
      { kind: 'moveUp', pos, label: 'Pindah ke atas', icon: 'i-lucide-arrow-up' },
      { kind: 'moveDown', pos, label: 'Pindah ke bawah', icon: 'i-lucide-arrow-down' }
    ],
    [{ kind: 'delete', pos, label: 'Hapus blok', icon: 'i-lucide-trash-2', color: 'error' as const }]
  ], handlers) as DropdownMenuItem[][]
}
</script>

<template>
  <div class="rounded-lg border border-default bg-default">
    <UEditor
      v-slot="{ editor, handlers: editorHandlers }"
      v-model="model"
      content-type="html"
      :editable="editable !== false"
      :handlers="handlers"
      :starter-kit="{ link: { openOnClick: false }, dropcursor: { color: 'var(--ui-primary)', width: 2 } }"
      placeholder="Tulis paragraf, atau ketik / untuk memilih blok…"
      class="blog-editor min-h-[28rem]"
      :ui="{ base: 'px-4 sm:ps-14 sm:pe-8 py-5' }"
    >
      <UEditorToolbar
        v-if="editable !== false"
        :editor="editor"
        :items="fixedToolbar"
        class="sticky top-0 z-10 overflow-x-auto border-b border-default bg-default/95 backdrop-blur px-2 py-1 rounded-t-lg"
      />
      <UEditorToolbar
        v-if="editable !== false"
        :editor="editor"
        :items="bubbleToolbar"
        layout="bubble"
      />
      <UEditorDragHandle
        v-if="editable !== false"
        v-slot="{ ui, onClick }"
        :editor="editor"
        class="hidden sm:flex"
        @node-change="selectedNode = $event"
      >
        <UTooltip text="Tambah blok di bawah">
          <UButton
            icon="i-lucide-plus"
            color="neutral"
            variant="ghost"
            size="sm"
            aria-label="Tambah blok di bawah"
            :class="ui.handle()"
            @click="(event: MouseEvent) => {
              event.stopPropagation()
              const node = onClick()
              editorHandlers.suggestion?.execute(editor, { pos: node?.pos }).run()
            }"
          />
        </UTooltip>
        <UDropdownMenu
          v-slot="{ open }"
          :modal="false"
          :items="blockMenu(editor)"
          :content="{ side: 'left' }"
          :ui="{ content: 'w-52', label: 'text-xs' }"
          @update:open="editor.chain().setMeta('lockDragHandle', $event).run()"
        >
          <UButton
            color="neutral"
            variant="ghost"
            active-variant="soft"
            size="sm"
            icon="i-lucide-grip-vertical"
            aria-label="Seret atau buka menu blok"
            :active="open"
            :class="ui.handle()"
          />
        </UDropdownMenu>
      </UEditorDragHandle>
      <UEditorSuggestionMenu
        :editor="editor"
        :items="suggestionItems"
      />
    </UEditor>
    <BlogImageDialog
      v-model:open="imageOpen"
      @pick="insertImage"
    />
  </div>
</template>

<style scoped>
/* Blocks read like the published article; the selected image gets a ring so it is clear what Delete removes. */
.blog-editor :deep(.ProseMirror) {
  font-size: 1.0625rem;
  line-height: 1.75;
}
.blog-editor :deep(.ProseMirror img) {
  border-radius: 0.5rem;
  max-width: 100%;
  height: auto;
}
.blog-editor :deep(.ProseMirror img.ProseMirror-selectednode) {
  outline: 3px solid var(--ui-primary);
  outline-offset: 2px;
}
</style>
