import React, { useState, useRef, useEffect, useCallback } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, BackHandler } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/hooks/useAppTheme';
import { Card } from '../../src/components/common/Card';
import { AssetForm, AssetFormData } from '../../src/components/asset/AssetForm';
import { CameraScannerModal } from '../../src/components/document/CameraScannerModal';
import { DocumentPickerModal } from '../../src/components/document/DocumentPickerModal';
import { ReviewExtractionView } from '../../src/components/document/ReviewExtractionView';
import { assetRepository } from '../../src/db/assets';
import { recognizeDocumentsText, OcrServiceError } from '../../src/services/ocr';
import { deleteFileFromPrivateStorage } from '../../src/services/documents';
import { extractDocumentFields, OcrExtractionResult } from '../../src/logic/ocrExtraction';
import { maskSensitivePaymentDetails } from '../../src/logic/privacy';
import { generateId } from '../../src/utils/id';
import { Radius, Spacing, Typography } from '../../src/theme/tokens';
import type { Asset, AssetDocument, DocumentType } from '../../src/types/models';

type AddMode = 'options' | 'processing' | 'review' | 'form';

interface OptionItem {
  id: string;
  icon: string;
  titleKey: string;
  descKey: string;
  active: boolean;
  defaultDocType?: DocumentType;
}

const OPTIONS: OptionItem[] = [
  {
    id: 'scan_bill',
    icon: 'file-document-outline',
    titleKey: 'addAsset.scanBill',
    descKey: 'addAsset.scanBillDesc',
    active: true,
    defaultDocType: 'invoice',
  },
  {
    id: 'scan_warranty',
    icon: 'shield-check-outline',
    titleKey: 'addAsset.scanWarranty',
    descKey: 'addAsset.scanWarrantyDesc',
    active: true,
    defaultDocType: 'warrantyCard',
  },
  {
    id: 'scan_label',
    icon: 'barcode-scan',
    titleKey: 'addAsset.scanProductLabel',
    descKey: 'addAsset.scanProductLabelDesc',
    active: true,
    defaultDocType: 'productLabel',
  },
  {
    id: 'scan_vehicle',
    icon: 'car-outline',
    titleKey: 'addAsset.scanVehicleDoc',
    descKey: 'addAsset.scanVehicleDocDesc',
    active: true,
    defaultDocType: 'registrationCertificate',
  },
  {
    id: 'upload_doc',
    icon: 'file-upload-outline',
    titleKey: 'addAsset.uploadDoc',
    descKey: 'addAsset.uploadDocDesc',
    active: true,
    defaultDocType: 'invoice',
  },
  {
    id: 'manual',
    icon: 'form-textbox',
    titleKey: 'addAsset.enterManually',
    descKey: 'addAsset.enterManuallyDesc',
    active: true,
  },
];

export default function AddAssetScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();

  const [mode, setMode] = useState<AddMode>('options');
  const [attachedDocs, setAttachedDocs] = useState<AssetDocument[]>([]);
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [cameraType, setCameraType] = useState<DocumentType>('invoice');
  const [pickerModalVisible, setPickerModalVisible] = useState(false);
  const [extractionResult, setExtractionResult] = useState<OcrExtractionResult | null>(null);
  const [prefillValues, setPrefillValues] = useState<Partial<Asset>>({});
  const [ocrProgress, setOcrProgress] = useState<{ currentPage: number; totalPages: number } | null>(
    null
  );
  const ocrCancelledRef = useRef(false);

  const draftDocsRef = useRef<AssetDocument[]>([]);
  const isSavedRef = useRef(false);

  const updateDraftDocs = useCallback((docs: AssetDocument[]) => {
    draftDocsRef.current = docs;
    setAttachedDocs(docs);
  }, []);

  const cleanupDraftFiles = useCallback((docs: AssetDocument[]) => {
    docs.forEach((doc) => {
      deleteFileFromPrivateStorage(doc.fileUri).catch((err) => {
        console.warn('Failed to delete abandoned draft file:', err);
      });
    });
  }, []);

  const resetDraftState = useCallback(
    (deleteFiles = true) => {
      ocrCancelledRef.current = true;
      setOcrProgress(null);
      if (deleteFiles && !isSavedRef.current && draftDocsRef.current.length > 0) {
        cleanupDraftFiles(draftDocsRef.current);
      }
      draftDocsRef.current = [];
      setAttachedDocs([]);
      setExtractionResult(null);
      setPrefillValues({});
      setCameraModalVisible(false);
      setPickerModalVisible(false);
      setMode('options');
    },
    [cleanupDraftFiles]
  );

  // Ensure any abandoned draft files are deleted when leaving Add Asset without saving
  useEffect(() => {
    return () => {
      ocrCancelledRef.current = true;
      if (!isSavedRef.current && draftDocsRef.current.length > 0) {
        cleanupDraftFiles(draftDocsRef.current);
      }
    };
  }, [cleanupDraftFiles]);

  const handleBack = useCallback(() => {
    if (mode === 'form' && extractionResult) {
      setMode('review');
      return true;
    }
    if (mode === 'form' || mode === 'review' || mode === 'processing') {
      resetDraftState(true);
      return true;
    }
    resetDraftState(true);
    router.back();
    return true;
  }, [mode, extractionResult, resetDraftState, router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBack);
    return () => sub.remove();
  }, [handleBack]);

  const handleOptionPress = (option: OptionItem) => {
    if (draftDocsRef.current.length > 0) {
      resetDraftState(true);
    }
    if (option.id === 'manual') {
      setPrefillValues({ documents: [] });
      setExtractionResult(null);
      setMode('form');
    } else if (option.id === 'upload_doc') {
      setPickerModalVisible(true);
    } else if (option.defaultDocType) {
      setCameraType(option.defaultDocType);
      setCameraModalVisible(true);
    }
  };

  const getOcrFallbackMessage = (err: unknown): string => {
    if (err instanceof OcrServiceError) {
      switch (err.reason) {
        case 'NO_TEXT_FOUND':
          return t('ocr.fallbackFailedDesc');
        case 'PDF_PASSWORD_PROTECTED':
          return t('ocr.fallbackPdfPasswordDesc');
        case 'PDF_CORRUPT':
          return t('ocr.fallbackPdfCorruptDesc');
        case 'PDF_TOO_LARGE':
          return t('ocr.fallbackPdfTooLargeDesc');
        case 'PDF_RENDER_FAILED':
          return err.message
            ? `${t('ocr.fallbackPdfRenderFailedDesc')}\n\n(${err.message})`
            : t('ocr.fallbackPdfRenderFailedDesc');
        case 'ENGINE_UNAVAILABLE':
        default:
          return t('ocr.fallbackUnavailableDesc');
      }
    }
    return t('ocr.fallbackUnavailableDesc');
  };

  const runOcrAndTransition = async (newDocs: AssetDocument[], hintType: DocumentType) => {
    const combinedDocs = [...newDocs];
    ocrCancelledRef.current = false;
    setOcrProgress(null);
    updateDraftDocs(combinedDocs);
    setMode('processing');

    try {
      const ocrResult = await recognizeDocumentsText(
        newDocs.map((d) => ({ uri: d.fileUri, mimeType: d.mimeType })),
        {
          onProgress: (p) => setOcrProgress(p),
          isCancelled: () => ocrCancelledRef.current,
        }
      );

      if (ocrCancelledRef.current) return;

      const maskedText = maskSensitivePaymentDetails(ocrResult.fullText);

      // Persist full recognised text (with payment details masked) for later search
      const docsWithOcr = combinedDocs.map((doc) => ({
        ...doc,
        extractedText: doc.extractedText || maskedText,
      }));
      updateDraftDocs(docsWithOcr);

      const extracted = extractDocumentFields(maskedText, hintType);
      setExtractionResult(extracted);
      setMode('review');
    } catch (err: any) {
      if (ocrCancelledRef.current) return;
      // Friendly fallback to manual form with image/PDF attached
      Alert.alert(
        t('ocr.fallbackUnavailableTitle'),
        getOcrFallbackMessage(err),
        [{ text: t('common.ok') }]
      );
      setExtractionResult(null);
      setPrefillValues({ documents: combinedDocs });
      setMode('form');
    } finally {
      setOcrProgress(null);
    }
  };

  const handleCameraSaved = (docs: AssetDocument[]) => {
    setCameraModalVisible(false);
    runOcrAndTransition(docs, cameraType);
  };

  const handlePickerSelected = (docs: AssetDocument[]) => {
    setPickerModalVisible(false);
    runOcrAndTransition(docs, docs[0]?.type || 'invoice');
  };

  const handleConfirmReviewSave = async (
    formData: AssetFormData,
    updatedDocs: AssetDocument[]
  ) => {
    await handleSaveAsset({
      ...formData,
      documents: updatedDocs,
    });
  };

  const handleOpenFullFormFromReview = (
    partialData: Partial<AssetFormData>,
    updatedDocs: AssetDocument[]
  ) => {
    updateDraftDocs(updatedDocs);
    setPrefillValues({
      ...partialData,
      documents: updatedDocs,
    });
    setMode('form');
  };

  const handleSaveAsset = async (formData: AssetFormData) => {
    const now = new Date().toISOString();
    const finalDocs = formData.documents && formData.documents.length > 0
      ? formData.documents
      : attachedDocs;

    const newAsset: Asset = {
      id: generateId('ast'),
      name: formData.name,
      category: formData.category,
      brand: formData.brand,
      modelNumber: formData.modelNumber,
      serialNumber: formData.serialNumber,
      imeiNumber: formData.imeiNumber,
      purchaseDate: formData.purchaseDate,
      purchasePrice: formData.purchasePrice,
      seller: formData.seller,
      invoiceNumber: formData.invoiceNumber,
      location: formData.location,
      warrantyProvider: formData.warrantyProvider,
      warrantyStartDate: formData.warrantyStartDate,
      warrantyEndDate: formData.warrantyEndDate,
      warrantyDurationMonths: formData.warrantyDurationMonths,
      coverageDetails: formData.coverageDetails,
      exclusions: formData.exclusions,
      customerCareNumber: formData.customerCareNumber,
      claimInstructions: formData.claimInstructions,
      registrationNumber: formData.registrationNumber,
      chassisNumber: formData.chassisNumber,
      engineNumber: formData.engineNumber,
      fuelType: formData.fuelType,
      insuranceProvider: formData.insuranceProvider,
      insurancePolicyNumber: formData.insurancePolicyNumber,
      insuranceExpiry: formData.insuranceExpiry,
      pucExpiry: formData.pucExpiry,
      registrationExpiry: formData.registrationExpiry,
      odometerReadings: formData.odometerReadings || [],
      notes: formData.notes,
      photos: formData.photos,
      documents: finalDocs,
      maintenanceTasks: [],
      serviceHistory: [],
      reminders: [],
      createdAt: now,
      updatedAt: now,
    };

    try {
      await assetRepository.insert(newAsset);
      isSavedRef.current = true;
      draftDocsRef.current = [];
      setAttachedDocs([]);
      setExtractionResult(null);
      setPrefillValues({});
      // Navigate to the newly created asset details
      router.replace(`/asset/${newAsset.id}` as any);
    } catch (e) {
      console.error('Failed to create asset:', e);
      Alert.alert(t('common.error'), t('errors.saveFailed'));
    }
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      {/* Top Navigation Bar */}
      <View style={[styles.topBar, { borderBottomColor: theme.custom.border }]}>
        <TouchableOpacity
          onPress={handleBack}
          style={styles.backBtn}
        >
          <MaterialCommunityIcons
            name="arrow-left"
            size={24}
            color={theme.colors.onSurface}
          />
        </TouchableOpacity>
        <Text style={[styles.topTitle, { color: theme.colors.onSurface }]}>
          {mode === 'review'
            ? t('ocr.reviewTitle')
            : mode === 'form'
            ? t('assetForm.newTitle')
            : t('addAsset.title')}
        </Text>
        <View style={styles.backBtn} />
      </View>

      {mode === 'processing' ? (
        <View style={styles.processingContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={[styles.processingTitle, { color: theme.colors.onSurface }]}>
            {ocrProgress
              ? t('ocr.readingPage', {
                  current: ocrProgress.currentPage,
                  total: ocrProgress.totalPages,
                })
              : t('ocr.readingTitle')}
          </Text>
          <Text style={[styles.processingSubtitle, { color: theme.custom.textSecondary }]}>
            {t('ocr.readingSubtitle')}
          </Text>
        </View>
      ) : mode === 'review' && extractionResult ? (
        <ReviewExtractionView
          extraction={extractionResult}
          documents={attachedDocs}
          onConfirmSave={handleConfirmReviewSave}
          onOpenFullForm={handleOpenFullFormFromReview}
        />
      ) : mode === 'options' ? (
        <ScrollView
          contentContainerStyle={styles.optionsContent}
          showsVerticalScrollIndicator={false}
        >
          <Text style={[styles.subtitle, { color: theme.custom.textSecondary }]}>
            {t('addAsset.subtitle')}
          </Text>

          {OPTIONS.map((opt) => {
            const iconColors =
              opt.id === 'scan_warranty'
                ? { bg: theme.custom.statusWarningBg, fg: theme.custom.statusWarning }
                : opt.id === 'scan_vehicle'
                ? { bg: theme.custom.statusActiveBg, fg: theme.custom.statusActive }
                : opt.id === 'manual'
                ? { bg: theme.custom.surfaceVariant, fg: theme.colors.onSurface }
                : { bg: theme.colors.primaryContainer, fg: theme.colors.primary };

            return (
              <Card
                key={opt.id}
                onPress={() => handleOptionPress(opt)}
                elevated={opt.active}
                style={[
                  styles.optionCard,
                  !opt.active && styles.inactiveCard,
                ]}
              >
                <View style={styles.optionRow}>
                  <View
                    style={[
                      styles.iconBox,
                      {
                        backgroundColor: opt.active
                          ? iconColors.bg
                          : theme.custom.surfaceVariant,
                      },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={opt.icon as any}
                      size={24}
                      color={opt.active ? iconColors.fg : theme.custom.textDisabled}
                    />
                  </View>

                  <View style={styles.optionTextCol}>
                    <View style={styles.titleRow}>
                      <Text
                        style={[
                          styles.optionTitle,
                          {
                            color: opt.active
                              ? theme.colors.onSurface
                              : theme.custom.textSecondary,
                          },
                        ]}
                      >
                        {t(opt.titleKey)}
                      </Text>
                      {!opt.active && (
                        <View
                          style={[
                            styles.badge,
                            { backgroundColor: theme.custom.surfaceVariant },
                          ]}
                        >
                          <Text
                            style={[
                              styles.badgeText,
                              { color: theme.custom.textDisabled },
                            ]}
                          >
                            {t('common.comingSoon')}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.optionDesc,
                        { color: theme.custom.textSecondary },
                      ]}
                    >
                      {t(opt.descKey)}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.chevronCircle,
                      { backgroundColor: theme.custom.surfaceVariant },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="chevron-right"
                      size={18}
                      color={theme.custom.textSecondary}
                    />
                  </View>
                </View>
              </Card>
            );
          })}
        </ScrollView>
      ) : (
        <AssetForm
          initialValues={
            Object.keys(prefillValues).length > 0
              ? prefillValues
              : { documents: attachedDocs }
          }
          onSubmit={handleSaveAsset}
          onDocumentsChange={updateDraftDocs}
        />
      )}

      {/* Camera Scanner Modal for Add Asset Scan options (Stage 5) */}
      <CameraScannerModal
        visible={cameraModalVisible}
        defaultType={cameraType}
        onSave={handleCameraSaved}
        onClose={() => setCameraModalVisible(false)}
      />

      {/* Document Picker Modal for Upload Doc option (Stage 5) */}
      <DocumentPickerModal
        visible={pickerModalVisible}
        defaultType="invoice"
        onDocumentsSelected={handlePickerSelected}
        onClose={() => setPickerModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    ...Typography.titleMedium,
    fontWeight: '700',
  },
  optionsContent: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  subtitle: {
    ...Typography.bodyMedium,
    marginBottom: Spacing.lg,
  },
  optionCard: {
    marginBottom: Spacing.md,
    padding: Spacing.md,
  },
  inactiveCard: {
    opacity: 0.85,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  chevronCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTextCol: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  optionTitle: {
    ...Typography.titleSmall,
    fontWeight: '600',
  },
  optionDesc: {
    ...Typography.bodySmall,
  },
  badge: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: 1,
    borderRadius: Radius.sm,
  },
  badgeText: {
    ...Typography.labelSmall,
    fontSize: 10,
    fontWeight: '600',
  },
  processingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  processingTitle: {
    ...Typography.titleMedium,
    fontWeight: '700',
    marginTop: Spacing.lg,
    textAlign: 'center',
  },
  processingSubtitle: {
    ...Typography.bodyMedium,
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
});
