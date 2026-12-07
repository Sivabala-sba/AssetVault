import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Text, Chip } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../hooks/useAppTheme';
import { Card } from '../common/Card';
import { AppTextField } from '../common/AppTextField';
import { DatePickerField } from '../common/DatePickerField';
import { SimpleDatePickerModal } from '../common/SimpleDatePickerModal';
import { AppButton } from '../common/AppButton';
import { DocumentViewerModal } from './DocumentViewerModal';
import { CATEGORIES } from '../../constants/categories';
import { calculateWarrantyEndDate } from '../../logic/warranty';
import { formatIndianDate } from '../../logic/formatting';
import { resolveDocumentUri } from '../../services/documents';
import { format } from 'date-fns';
import { generateId } from '../../utils/id';
import {
  OcrDocumentClass,
  OcrExtractionResult,
  mapOcrClassToDocumentType,
} from '../../logic/ocrExtraction';
import { Radius, Spacing, Typography } from '../../theme/tokens';
import type { AssetCategory, AssetDocument } from '../../types/models';
import type { AssetFormData } from '../asset/AssetForm';

const OCR_CLASSES: OcrDocumentClass[] = [
  'receiptInvoice',
  'warrantyCard',
  'productLabel',
  'vehicleDocument',
  'serviceBill',
  'manual',
  'unknown',
];

interface ReviewExtractionViewProps {
  extraction: OcrExtractionResult;
  documents: AssetDocument[];
  onConfirmSave: (data: AssetFormData, updatedDocuments: AssetDocument[]) => Promise<void>;
  onOpenFullForm: (data: Partial<AssetFormData>, updatedDocuments: AssetDocument[]) => void;
}

interface HighlightWrapperProps {
  needsCheck: boolean;
  reason?: string;
  children: React.ReactNode;
}

function AmberHighlightWrapper({ needsCheck, reason, children }: HighlightWrapperProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  if (!needsCheck) {
    return <View style={styles.fieldWrap}>{children}</View>;
  }

  return (
    <View
      style={[
        styles.amberBox,
        {
          backgroundColor: theme.dark ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
          borderColor: '#F59E0B',
        },
      ]}
    >
      <View style={styles.amberBadgeRow}>
        <View style={styles.amberBadge}>
          <MaterialCommunityIcons name="alert-circle-outline" size={14} color="#92400E" />
          <Text style={styles.amberBadgeText}>{t('ocr.pleaseCheck')}</Text>
        </View>
        {reason ? (
          <Text
            style={[
              styles.amberReason,
              { color: theme.dark ? '#FCD34D' : '#92400E' },
            ]}
            numberOfLines={2}
          >
            {reason}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function ReviewExtractionView({
  extraction,
  documents,
  onConfirmSave,
  onOpenFullForm,
}: ReviewExtractionViewProps) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  // Document classification state
  const [docClass, setDocClass] = useState<OcrDocumentClass>(extraction.documentClass);

  // Common / Appliance fields
  const [productName, setProductName] = useState(extraction.productName.value || '');
  const [category, setCategory] = useState<AssetCategory>(
    extraction.categoryGuess.value || 'homeAppliance'
  );
  const [brand, setBrand] = useState(extraction.brand.value || '');
  const [modelNumber, setModelNumber] = useState(extraction.modelNumber.value || '');
  const [serialNumber, setSerialNumber] = useState(extraction.serialNumber.value || '');
  const [imeiNumber, setImeiNumber] = useState(extraction.imeiNumber.value || '');
  const [purchaseDate, setPurchaseDate] = useState<string | undefined>(
    extraction.purchaseDate.value
  );
  const [purchasePriceStr, setPurchasePriceStr] = useState(
    extraction.purchasePrice.value !== undefined ? String(extraction.purchasePrice.value) : ''
  );
  const [seller, setSeller] = useState(extraction.seller.value || '');
  const [invoiceNumber, setInvoiceNumber] = useState(extraction.invoiceNumber.value || '');
  const [warrantyMonthsStr, setWarrantyMonthsStr] = useState(
    extraction.warrantyDurationMonths.value !== undefined
      ? String(extraction.warrantyDurationMonths.value)
      : ''
  );
  const [customerCareNumber, setCustomerCareNumber] = useState(
    extraction.customerCareNumber.value || ''
  );

  // Vehicle-specific fields
  const [regNumber, setRegNumber] = useState(extraction.vehicle.registrationNumber.value || '');
  const [chassisNumber, setChassisNumber] = useState(extraction.vehicle.chassisNumber.value || '');
  const [engineNumber, setEngineNumber] = useState(extraction.vehicle.engineNumber.value || '');
  const [fuelType, setFuelType] = useState(extraction.vehicle.fuelType.value || '');
  const [ownerName, setOwnerName] = useState(extraction.vehicle.ownerName.value || '');
  const [validUpto, setValidUpto] = useState<string | undefined>(
    extraction.vehicle.validUpto.value
  );
  const [rtoOrInsurer, setRtoOrInsurer] = useState(
    extraction.vehicle.insuranceProvider.value || extraction.vehicle.rtoOrInsurer.value || ''
  );
  const [policyNumber, setPolicyNumber] = useState(
    extraction.vehicle.insurancePolicyNumber.value || ''
  );
  const [insuranceExpiry, setInsuranceExpiry] = useState<string | undefined>(
    extraction.vehicle.insuranceExpiry.value
  );
  const [pucExpiry, setPucExpiry] = useState<string | undefined>(
    extraction.vehicle.pucExpiry.value
  );
  const [registrationExpiry, setRegistrationExpiry] = useState<string | undefined>(
    extraction.vehicle.registrationExpiry.value || extraction.vehicle.validUpto.value
  );
  const [odometerStr, setOdometerStr] = useState(
    extraction.vehicle.odometerReading.value !== undefined
      ? String(extraction.vehicle.odometerReading.value)
      : ''
  );

  // Track which fields user manually edited so amber highlight clears smoothly
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({});
  const markEdited = (key: string) =>
    setEditedFields((prev) => (prev[key] ? prev : { ...prev, [key]: true }));

  // Modals & UI state
  const [nameError, setNameError] = useState<string | null>(null);
  const [purchaseDateModalVisible, setPurchaseDateModalVisible] = useState(false);
  const [validUptoModalVisible, setValidUptoModalVisible] = useState(false);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [showRawText, setShowRawText] = useState(false);
  const [saving, setSaving] = useState(false);

  const isVehicle = docClass === 'vehicleDocument';

  const handleClassChange = (newClass: OcrDocumentClass) => {
    setDocClass(newClass);
    if (newClass === 'vehicleDocument') {
      setCategory('vehicle');
    }
  };

  // Compute warranty end date preview
  const parsedMonths = warrantyMonthsStr ? parseInt(warrantyMonthsStr, 10) : undefined;
  const validMonths = parsedMonths && !isNaN(parsedMonths) && parsedMonths > 0 ? parsedMonths : undefined;
  const calculatedExpiry =
    !isVehicle && purchaseDate && validMonths
      ? calculateWarrantyEndDate(purchaseDate, validMonths) ?? undefined
      : undefined;

  const buildUpdatedDocuments = (): AssetDocument[] => {
    const mappedType = mapOcrClassToDocumentType(docClass, extraction.fullText);
    return documents.map((doc, idx) => ({
      ...doc,
      type: idx === 0 ? mappedType : doc.type,
      extractedText: extraction.fullText,
    }));
  };

  const buildFormData = (): AssetFormData => {
    const priceNum = purchasePriceStr
      ? parseFloat(purchasePriceStr.replace(/[^0-9.]/g, ''))
      : undefined;

    const updatedDocs = buildUpdatedDocuments();

    if (isVehicle) {
      const odoKm = odometerStr ? parseFloat(odometerStr.replace(/[^0-9.]/g, '')) : undefined;
      const odometerReadings =
        odoKm && !isNaN(odoKm) && odoKm > 0
          ? [
              {
                id: generateId('odo'),
                date: purchaseDate || format(new Date(), 'yyyy-MM-dd'),
                readingKm: odoKm,
              },
            ]
          : [];

      return {
        name: productName.trim(),
        category,
        brand: brand.trim() || undefined,
        modelNumber: modelNumber.trim() || undefined,
        serialNumber: regNumber.trim() || chassisNumber.trim() || undefined,
        purchaseDate: purchaseDate || undefined,
        purchasePrice: priceNum && !isNaN(priceNum) ? priceNum : undefined,
        warrantyProvider: rtoOrInsurer.trim() || undefined,
        warrantyStartDate: purchaseDate || undefined,
        warrantyEndDate: insuranceExpiry || registrationExpiry || validUpto || undefined,
        customerCareNumber: customerCareNumber.trim() || undefined,
        registrationNumber: regNumber.trim() || undefined,
        chassisNumber: chassisNumber.trim() || undefined,
        engineNumber: engineNumber.trim() || undefined,
        fuelType: fuelType.trim() || undefined,
        insuranceProvider: rtoOrInsurer.trim() || undefined,
        insurancePolicyNumber: policyNumber.trim() || undefined,
        insuranceExpiry: insuranceExpiry || undefined,
        pucExpiry: pucExpiry || undefined,
        registrationExpiry: registrationExpiry || validUpto || undefined,
        odometerReadings,
        notes: ownerName.trim() ? `Owner: ${ownerName.trim()}` : undefined,
        photos: [],
        documents: updatedDocs,
      };
    }

    return {
      name: productName.trim(),
      category,
      brand: brand.trim() || undefined,
      modelNumber: modelNumber.trim() || undefined,
      serialNumber: serialNumber.trim() || undefined,
      imeiNumber: imeiNumber.trim() || undefined,
      purchaseDate: purchaseDate || undefined,
      purchasePrice: priceNum && !isNaN(priceNum) ? priceNum : undefined,
      seller: seller.trim() || undefined,
      invoiceNumber: invoiceNumber.trim() || undefined,
      warrantyStartDate: purchaseDate || undefined,
      warrantyDurationMonths: validMonths,
      warrantyEndDate: calculatedExpiry,
      customerCareNumber: customerCareNumber.trim() || undefined,
      notes: extraction.gstin.value ? `Seller GSTIN: ${extraction.gstin.value}` : undefined,
      photos: [],
      documents: updatedDocs,
    };
  };

  const handleSave = async () => {
    if (!productName.trim()) {
      setNameError(t('assetForm.nameError'));
      return;
    }
    setNameError(null);
    setSaving(true);
    try {
      const formData = buildFormData();
      const updatedDocs = buildUpdatedDocuments();
      await onConfirmSave(formData, updatedDocs);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenFullForm = () => {
    const formData = buildFormData();
    const updatedDocs = buildUpdatedDocuments();
    onOpenFullForm(formData, updatedDocs);
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header Notice */}
        <Text style={[styles.subtitle, { color: theme.custom.textSecondary }]}>
          {t('ocr.reviewSubtitle')}
        </Text>

        {/* Original Document Image Preview */}
        {documents.length > 0 && (
          <Card variant="outlined" style={styles.previewCard}>
            <View style={styles.previewHeader}>
              <Text style={[styles.sectionLabel, { color: theme.colors.primary }]}>
                {t('ocr.originalDocument')}
              </Text>
              <Text style={[styles.tapHint, { color: theme.custom.textSecondary }]}>
                {t('ocr.tapToZoom')}
              </Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.thumbStrip}>
              {documents.map((doc, idx) => (
                <TouchableOpacity
                  key={doc.id || idx}
                  onPress={() => {
                    setViewerIndex(idx);
                    setViewerVisible(true);
                  }}
                  activeOpacity={0.8}
                  style={styles.thumbWrap}
                >
                  <Image
                    source={{ uri: resolveDocumentUri(doc.fileUri) }}
                    style={styles.thumbImage}
                    resizeMode="cover"
                  />
                  <View style={styles.zoomBadge}>
                    <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#ffffff" />
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Card>
        )}

        {/* Detected Document Type */}
        <Card variant="outlined" style={styles.typeCard}>
          <View style={styles.typeHeader}>
            <Text style={[styles.sectionLabel, { color: theme.colors.primary }]}>
              {t('ocr.detectedType')}
            </Text>
            <Text style={[styles.tapHint, { color: theme.custom.textSecondary }]}>
              {t('ocr.changeTypeHint')}
            </Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {OCR_CLASSES.map((cls) => {
              const selected = docClass === cls;
              return (
                <Chip
                  key={cls}
                  selected={selected}
                  onPress={() => handleClassChange(cls)}
                  style={[
                    styles.classChip,
                    selected && { backgroundColor: theme.colors.primaryContainer },
                  ]}
                  textStyle={selected ? { color: theme.colors.primary, fontWeight: '700' } : undefined}
                >
                  {t(`ocr.classes.${cls}`)}
                </Chip>
              );
            })}
          </ScrollView>
        </Card>

        {/* Editable Extracted Fields */}
        {isVehicle ? (
          <View>
            <Text style={[styles.groupTitle, { color: theme.colors.primary }]}>
              {t('ocr.vehicleFields')}
            </Text>

            <AmberHighlightWrapper
              needsCheck={!editedFields.productName && extraction.productName.needsCheck}
              reason={extraction.productName.reason}
            >
              <AppTextField
                label={`${t('assetForm.nameLabel')} *`}
                value={productName}
                onChangeText={(val) => {
                  setProductName(val);
                  markEdited('productName');
                  if (val.trim()) setNameError(null);
                }}
                placeholder="e.g. Honda City ZX / Ather 450X"
                error={nameError || undefined}
              />
            </AmberHighlightWrapper>

            <AmberHighlightWrapper
              needsCheck={!editedFields.brand && extraction.brand.needsCheck}
              reason={extraction.brand.reason}
            >
              <AppTextField
                label={t('assetForm.brandLabel')}
                value={brand}
                onChangeText={(val) => {
                  setBrand(val);
                  markEdited('brand');
                }}
                placeholder="e.g. Honda, Tata, Maruti Suzuki"
              />
            </AmberHighlightWrapper>

            <AmberHighlightWrapper
              needsCheck={!editedFields.regNumber && extraction.vehicle.registrationNumber.needsCheck}
              reason={extraction.vehicle.registrationNumber.reason}
            >
              <AppTextField
                label={t('ocr.registrationNumber')}
                value={regNumber}
                onChangeText={(val) => {
                  setRegNumber(val);
                  markEdited('regNumber');
                }}
                placeholder="e.g. TN 01 AB 1234"
                autoCapitalize="characters"
              />
            </AmberHighlightWrapper>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('ocr.chassisNumber')}
                value={chassisNumber}
                onChangeText={setChassisNumber}
                autoCapitalize="characters"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('ocr.engineNumber')}
                value={engineNumber}
                onChangeText={setEngineNumber}
                autoCapitalize="characters"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('ocr.fuelType')}
                value={fuelType}
                onChangeText={setFuelType}
                placeholder="e.g. Petrol, Diesel, Electric, CNG"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('ocr.ownerName')}
                value={ownerName}
                onChangeText={setOwnerName}
              />
            </View>

            <AmberHighlightWrapper
              needsCheck={!editedFields.purchaseDate && extraction.purchaseDate.needsCheck}
              reason={extraction.purchaseDate.reason}
            >
              <DatePickerField
                label={t('assetForm.purchaseDateLabel')}
                value={purchaseDate}
                onPress={() => setPurchaseDateModalVisible(true)}
              />
            </AmberHighlightWrapper>

            <AmberHighlightWrapper
              needsCheck={!editedFields.validUpto && extraction.vehicle.validUpto.needsCheck}
              reason={extraction.vehicle.validUpto.reason}
            >
              <DatePickerField
                label={t('ocr.validUpto')}
                value={validUpto}
                onPress={() => setValidUptoModalVisible(true)}
              />
            </AmberHighlightWrapper>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('ocr.rtoOrInsurer')}
                value={rtoOrInsurer}
                onChangeText={setRtoOrInsurer}
                placeholder="e.g. ICICI Lombard / RTO Chennai"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('vehicle.insurancePolicyNumber')}
                value={policyNumber}
                onChangeText={setPolicyNumber}
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('vehicle.insuranceExpiry')}
                value={insuranceExpiry || ''}
                onChangeText={(val) => setInsuranceExpiry(val || undefined)}
                placeholder="YYYY-MM-DD"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('vehicle.pucExpiry')}
                value={pucExpiry || ''}
                onChangeText={(val) => setPucExpiry(val || undefined)}
                placeholder="YYYY-MM-DD"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('vehicle.registrationExpiry')}
                value={registrationExpiry || ''}
                onChangeText={(val) => setRegistrationExpiry(val || undefined)}
                placeholder="YYYY-MM-DD"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('vehicle.currentOdometer')}
                value={odometerStr}
                onChangeText={(val) => setOdometerStr(val.replace(/[^0-9]/g, ''))}
                keyboardType="numeric"
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('assetForm.customerCareLabel')}
                value={customerCareNumber}
                onChangeText={setCustomerCareNumber}
                keyboardType="phone-pad"
              />
            </View>
          </View>
        ) : (
          <View>
            <AmberHighlightWrapper
              needsCheck={!editedFields.productName && extraction.productName.needsCheck}
              reason={extraction.productName.reason}
            >
              <AppTextField
                label={`${t('assetForm.nameLabel')} *`}
                value={productName}
                onChangeText={(val) => {
                  setProductName(val);
                  markEdited('productName');
                  if (val.trim()) setNameError(null);
                }}
                placeholder={t('assetForm.namePlaceholder')}
                error={nameError || undefined}
              />
            </AmberHighlightWrapper>

            {/* Category Guess */}
            <AmberHighlightWrapper
              needsCheck={!editedFields.category && extraction.categoryGuess.needsCheck}
              reason={extraction.categoryGuess.reason}
            >
              <Text style={[styles.fieldSubLabel, { color: theme.custom.textSecondary }]}>
                {t('assetForm.categoryLabel')}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {CATEGORIES.map((cat) => {
                  const selected = category === cat.key;
                  return (
                    <Chip
                      key={cat.key}
                      selected={selected}
                      onPress={() => {
                        setCategory(cat.key);
                        markEdited('category');
                      }}
                      style={[
                        styles.classChip,
                        selected && { backgroundColor: theme.colors.primaryContainer },
                      ]}
                      textStyle={
                        selected ? { color: theme.colors.primary, fontWeight: '700' } : undefined
                      }
                    >
                      {t(cat.labelKey)}
                    </Chip>
                  );
                })}
              </ScrollView>
            </AmberHighlightWrapper>

            <AmberHighlightWrapper
              needsCheck={!editedFields.brand && extraction.brand.needsCheck}
              reason={extraction.brand.reason}
            >
              <AppTextField
                label={t('assetForm.brandLabel')}
                value={brand}
                onChangeText={(val) => {
                  setBrand(val);
                  markEdited('brand');
                }}
                placeholder={t('assetForm.brandPlaceholder')}
              />
            </AmberHighlightWrapper>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('assetForm.modelLabel')}
                value={modelNumber}
                onChangeText={setModelNumber}
                placeholder={t('assetForm.modelPlaceholder')}
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('assetForm.serialLabel')}
                value={serialNumber}
                onChangeText={setSerialNumber}
                placeholder={t('assetForm.serialPlaceholder')}
              />
            </View>

            {(category === 'electronics' || Boolean(imeiNumber)) && (
              <View style={styles.fieldWrap}>
                <AppTextField
                  label={t('assetForm.imeiLabel')}
                  value={imeiNumber}
                  onChangeText={setImeiNumber}
                  keyboardType="numeric"
                />
              </View>
            )}

            <AmberHighlightWrapper
              needsCheck={!editedFields.purchaseDate && extraction.purchaseDate.needsCheck}
              reason={extraction.purchaseDate.reason}
            >
              <DatePickerField
                label={t('assetForm.purchaseDateLabel')}
                value={purchaseDate}
                onPress={() => setPurchaseDateModalVisible(true)}
              />
            </AmberHighlightWrapper>

            <AmberHighlightWrapper
              needsCheck={!editedFields.purchasePrice && extraction.purchasePrice.needsCheck}
              reason={extraction.purchasePrice.reason}
            >
              <AppTextField
                label={t('assetForm.purchasePriceLabel')}
                value={purchasePriceStr}
                onChangeText={(val) => {
                  setPurchasePriceStr(val);
                  markEdited('purchasePrice');
                }}
                placeholder={t('assetForm.purchasePricePlaceholder')}
                keyboardType="numeric"
              />
            </AmberHighlightWrapper>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('assetForm.sellerLabel')}
                value={seller}
                onChangeText={setSeller}
                placeholder={t('assetForm.sellerPlaceholder')}
              />
            </View>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('assetForm.invoiceNumberLabel')}
                value={invoiceNumber}
                onChangeText={setInvoiceNumber}
                placeholder={t('assetForm.invoiceNumberPlaceholder')}
              />
              {extraction.gstin.value && (
                <Text style={[styles.gstinHint, { color: theme.custom.textSecondary }]}>
                  {t('ocr.gstin')}: {extraction.gstin.value}
                </Text>
              )}
            </View>

            <AmberHighlightWrapper
              needsCheck={
                !editedFields.warrantyMonths && extraction.warrantyDurationMonths.needsCheck
              }
              reason={extraction.warrantyDurationMonths.reason}
            >
              <AppTextField
                label={t('assetForm.warrantyDurationLabel')}
                value={warrantyMonthsStr}
                onChangeText={(val) => {
                  setWarrantyMonthsStr(val.replace(/[^0-9]/g, ''));
                  markEdited('warrantyMonths');
                }}
                placeholder={t('assetForm.warrantyDurationPlaceholder')}
                keyboardType="numeric"
              />
              {calculatedExpiry && (
                <Text style={[styles.expiryPreview, { color: theme.colors.primary }]}>
                  {t('assetForm.calculatedExpiry')}: {formatIndianDate(calculatedExpiry)}
                </Text>
              )}
            </AmberHighlightWrapper>

            <View style={styles.fieldWrap}>
              <AppTextField
                label={t('assetForm.customerCareLabel')}
                value={customerCareNumber}
                onChangeText={setCustomerCareNumber}
                placeholder={t('assetForm.customerCarePlaceholder')}
                keyboardType="phone-pad"
              />
            </View>
          </View>
        )}

        {/* Collapsible Recognised Text Preview */}
        <TouchableOpacity
          onPress={() => setShowRawText((prev) => !prev)}
          style={[styles.rawToggle, { borderColor: theme.custom.border }]}
        >
          <MaterialCommunityIcons
            name={showRawText ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={theme.colors.primary}
          />
          <Text style={[styles.rawToggleText, { color: theme.colors.primary }]}>
            {showRawText ? t('ocr.hideRecognisedText') : t('ocr.showRecognisedText')}
          </Text>
        </TouchableOpacity>

        {showRawText && (
          <View
            style={[
              styles.rawTextBox,
              { backgroundColor: theme.custom.surfaceVariant, borderColor: theme.custom.border },
            ]}
          >
            <Text style={[styles.rawTextLabel, { color: theme.custom.textSecondary }]}>
              {t('ocr.recognisedText')}
            </Text>
            <Text style={[styles.rawTextContent, { color: theme.colors.onSurface }]}>
              {extraction.fullText}
            </Text>
          </View>
        )}

        {/* Explicit Save & Full Form Buttons (Never Auto-Saved) */}
        <View style={styles.actionsCol}>
          <AppButton
            label={t('ocr.saveAsset')}
            onPress={handleSave}
            loading={saving}
            fullWidth
            icon="check-circle-outline"
          />
          <AppButton
            label={t('ocr.openFullForm')}
            variant="outline"
            onPress={handleOpenFullForm}
            disabled={saving}
            fullWidth
            style={{ marginTop: Spacing.sm }}
          />
        </View>
      </ScrollView>

      {/* Date Pickers */}
      <SimpleDatePickerModal
        visible={purchaseDateModalVisible}
        value={purchaseDate}
        onConfirm={(iso) => {
          setPurchaseDate(iso);
          markEdited('purchaseDate');
          setPurchaseDateModalVisible(false);
        }}
        onClear={() => {
          setPurchaseDate(undefined);
          markEdited('purchaseDate');
          setPurchaseDateModalVisible(false);
        }}
        onDismiss={() => setPurchaseDateModalVisible(false)}
      />

      <SimpleDatePickerModal
        visible={validUptoModalVisible}
        value={validUpto}
        onConfirm={(iso) => {
          setValidUpto(iso);
          markEdited('validUpto');
          setValidUptoModalVisible(false);
        }}
        onClear={() => {
          setValidUpto(undefined);
          markEdited('validUpto');
          setValidUptoModalVisible(false);
        }}
        onDismiss={() => setValidUptoModalVisible(false)}
      />

      {/* Fullscreen Document Viewer for inspecting original image */}
      <DocumentViewerModal
        visible={viewerVisible}
        documents={documents}
        initialIndex={viewerIndex}
        onClose={() => setViewerVisible(false)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl * 2,
  },
  subtitle: {
    ...Typography.bodyMedium,
    marginBottom: Spacing.md,
  },
  previewCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  previewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionLabel: {
    ...Typography.labelLarge,
    fontWeight: '700',
  },
  tapHint: {
    ...Typography.bodySmall,
    fontSize: 11,
  },
  thumbStrip: {
    flexDirection: 'row',
  },
  thumbWrap: {
    width: 110,
    height: 140,
    borderRadius: Radius.md,
    overflow: 'hidden',
    marginRight: Spacing.sm,
    position: 'relative',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  zoomBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: Radius.full,
    padding: 4,
  },
  typeCard: {
    padding: Spacing.md,
    marginBottom: Spacing.lg,
  },
  typeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  classChip: {
    marginRight: 4,
  },
  groupTitle: {
    ...Typography.titleSmall,
    fontWeight: '700',
    marginBottom: Spacing.sm,
  },
  fieldWrap: {
    marginBottom: Spacing.md,
  },
  fieldSubLabel: {
    ...Typography.labelMedium,
    marginBottom: Spacing.xs,
  },
  amberBox: {
    borderWidth: 1.5,
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  amberBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  amberBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FDE68A',
    paddingHorizontal: Spacing.xs,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    gap: 4,
  },
  amberBadgeText: {
    color: '#92400E',
    fontSize: 11,
    fontWeight: '700',
  },
  amberReason: {
    fontSize: 11,
    flex: 1,
  },
  gstinHint: {
    ...Typography.bodySmall,
    fontSize: 11,
    marginTop: 4,
  },
  expiryPreview: {
    ...Typography.bodySmall,
    fontWeight: '600',
    marginTop: 4,
  },
  rawToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    marginTop: Spacing.sm,
    gap: 6,
  },
  rawToggleText: {
    ...Typography.labelMedium,
    fontWeight: '600',
  },
  rawTextBox: {
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    marginTop: Spacing.sm,
  },
  rawTextLabel: {
    ...Typography.labelSmall,
    marginBottom: Spacing.xs,
  },
  rawTextContent: {
    ...Typography.bodySmall,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  actionsCol: {
    marginTop: Spacing.xl,
  },
});
