import { useState } from 'react'
import { UploadDropzone } from '@/components/assessment/Files'
import { Status } from '@/components/ui'
import { ActionButton } from '@/components/workspace/WorkspaceUI'
import { PDF_MAX_BYTES } from '@/services/pdf-import'
import { formatFileSize } from '@/services/presentation'

export function PdfImportUpload({
  label,
  pending,
  close,
  onFileChange,
  upload,
}: {
  label: string
  pending: boolean
  close(): void
  onFileChange(): void
  upload(file: File): void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState('')

  function choose(files: File[]) {
    if (!files.length) return
    onFileChange()
    const [first] = files
    if (files.length !== 1) {
      setError('Choose one PDF at a time.')
    } else if (first.type !== 'application/pdf' && !/\.pdf$/i.test(first.name)) {
      setError('Choose a PDF file.')
    } else if (!first.size || first.size > PDF_MAX_BYTES) {
      setError(first.size ? 'The PDF exceeds the 10 MiB limit.' : 'The PDF is empty.')
    } else {
      setFile(first)
      setError('')
      return
    }
    setFile(null)
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (file && !pending) upload(file)
      }}
    >
      <fieldset className="assessment-upload" disabled={pending}>
        <legend>{label}</legend>
        <UploadDropzone
          label={label}
          accept=".pdf,application/pdf"
          hint="One PDF with selectable text, up to 10 MiB and 30 pages."
          disabled={pending}
          onFiles={choose}
        />
        {error && <Status error>{error}</Status>}
        {file && (
          <ul className="assessment-files upload-file-list" aria-live="polite">
            <li className="upload-file-card">
              <span className="upload-file-badge is-pdf" aria-hidden="true">
                PDF
              </span>
              <div className="upload-file-info">
                <strong className="upload-file-name">{file.name}</strong>
                <div className="upload-file-meta">{formatFileSize(file.size)}</div>
              </div>
              <div className="actions">
                <ActionButton
                  danger
                  tone="secondary"
                  icon="trash-white"
                  aria-label={'Remove ' + file.name}
                  onClick={() => {
                    setFile(null)
                    onFileChange()
                  }}
                >
                  Remove
                </ActionButton>
              </div>
            </li>
          </ul>
        )}
      </fieldset>
      <div className="actions">
        <ActionButton tone="secondary" icon="cancel-dark" disabled={pending} onClick={close}>
          Cancel
        </ActionButton>
        <ActionButton type="submit" disabled={!file || pending}>
          {pending ? 'Uploading…' : 'Upload PDF'}
        </ActionButton>
      </div>
    </form>
  )
}
