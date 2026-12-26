import React, { useEffect, useState } from 'react';
import { Loader2, Shield, UploadCloud, X } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useToast } from '../../context/ToastContext';

interface SchoolFeaturePolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
  schoolId?: number;
  schoolName?: string;
}

export const SchoolFeaturePolicyModal: React.FC<SchoolFeaturePolicyModalProps> = ({
  isOpen,
  onClose,
  schoolId,
  schoolName,
}) => {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadEnabled, setUploadEnabled] = useState(true);
  const [securityEnabled, setSecurityEnabled] = useState(true);

  useEffect(() => {
    if (!isOpen || !schoolId) return;
    setLoading(true);
    apiClient
      .get(`/api/schools/${schoolId}/feature-policy/`)
      .then((res) => {
        setUploadEnabled(Boolean(res.data?.upload_material_enabled ?? true));
        setSecurityEnabled(Boolean(res.data?.exam_security_enabled ?? true));
      })
      .catch(() => {
        toast.error('Failed to load school feature settings.');
      })
      .finally(() => setLoading(false));
  }, [isOpen, schoolId]);

  if (!isOpen || !schoolId) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiClient.post(`/api/schools/${schoolId}/feature-policy/`, {
        upload_material_enabled: uploadEnabled,
        exam_security_enabled: securityEnabled,
      });
      toast.success(`Updated feature controls for ${schoolName || 'school'}.`);
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || 'Failed to save school controls.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40 backdrop-blur-xs">
      <div className="bg-surface border border-border rounded-card shadow-float w-full max-w-md overflow-hidden font-body">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h3 className="font-heading font-bold text-base text-ink">
              School Feature Controls
            </h3>
            <p className="text-xs text-ink/60">{schoolName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-pill hover:bg-bg text-ink/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink/60">
              <Loader2 className="w-4 h-4 animate-spin text-forest" />
              <span>Loading controls...</span>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 p-3.5 rounded-card border border-border bg-bg/60">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-heading font-semibold text-sm text-ink">
                    <UploadCloud className="w-4 h-4 text-forest" />
                    <span>Upload Material Access</span>
                  </div>
                  <p className="text-[11px] text-ink/60 leading-relaxed">
                    When disabled, the entire school (staff &amp; students) cannot see or access Upload Material anywhere in the app or API.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={uploadEnabled}
                  onClick={() => setUploadEnabled((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                    uploadEnabled ? 'bg-forest' : 'bg-ink/25'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      uploadEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-start justify-between gap-4 p-3.5 rounded-card border border-border bg-bg/60">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-heading font-semibold text-sm text-ink">
                    <Shield className="w-4 h-4 text-ember" />
                    <span>Exam Security (Proctoring)</span>
                  </div>
                  <p className="text-[11px] text-ink/60 leading-relaxed">
                    Turn off for fast testing on this school. Students will silently have no fullscreen lock, tab-switch warnings, or restrictions — they will never know this setting exists.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={securityEnabled}
                  onClick={() => setSecurityEnabled((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                    securityEnabled ? 'bg-forest' : 'bg-ember'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      securityEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-bg/40">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-pill border border-border bg-surface text-xs font-heading font-semibold text-ink hover:bg-bg cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || saving}
            onClick={handleSave}
            className="px-4 py-2 rounded-pill bg-forest text-white text-xs font-heading font-semibold hover:bg-forest-dark cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save Controls</span>
          </button>
        </div>
      </div>
    </div>
  );
};
