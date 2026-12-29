# Daftar tabel dalam bentuk normal ketiga

Dibuat oleh `node generators/be-nest/tools/normal-check.mjs --update`; jangan diedit. Aturannya ada di [07-normalisasi.md](07-normalisasi.md).

## 1. Tabel kelima component Penjualan

Cara membaca: `atribut: tabel`. `[n]` = daftar, jadi barisnya menunjuk ke pemiliknya (`owner_id`); tanpa `[n]` = objek, jadi pemiliknya menunjuk ke barisnya (`<atribut>_id`). Di aplikasi, nama tabel diawali id component: `order_product_order`.

<details><summary><b>Pelanggan</b> (tmf632/5.0.0): 61 tabel</summary>

```text
individual
├─ externalReference [n]: external_identifier
├─ partyCharacteristic [n]: characteristic
│  ├─ value [n]: characteristic_value
│  └─ characteristicRelationship [n]: characteristic_relationship
├─ taxExemptionCertificate [n]: tax_exemption_certificate
│  ├─ validFor: time_period
│  ├─ attachment: attachment_ref_or_value
│  │  ├─ size: quantity
│  │  └─ validFor: time_period
│  └─ taxDefinition [n]: tax_definition
│     └─ validFor: time_period
├─ creditRating [n]: party_credit_profile
│  └─ validFor: time_period
├─ relatedParty [n]: related_party_or_party_role
│  └─ partyOrPartyRole: party_or_party_role
│     ├─ existsDuring: time_period
│     ├─ organizationParentRelationship: organization_parent_relationship
│     │  └─ organization: organization_ref
│     ├─ engagedParty: party_ref
│     ├─ partyRoleSpecification: party_role_specification_ref
│     ├─ validFor: time_period
│     ├─ externalReference [n]: party_or_party_role_external_reference
│     ├─ partyCharacteristic [n]: party_or_party_role_party_characteristic
│     │  ├─ value [n]: party_or_party_role_party_characteristic_value
│     │  └─ characteristicRelationship [n]: party_or_party_role_party_characteristic_relationship
│     ├─ taxExemptionCertificate [n]: party_or_party_role_tax_exemption_certificate
│     │  ├─ validFor: time_period
│     │  ├─ attachment: attachment_ref_or_value (isinya di atas)
│     │  └─ taxDefinition [n]: tax_definition2
│     │     └─ validFor: time_period
│     ├─ creditRating [n]: party_or_party_role_credit_rating
│     │  └─ validFor: time_period
│     ├─ relatedParty [n]: party_or_party_role_related_party
│     │  └─ partyOrPartyRole: party_ref_or_party_role_ref (hanya rujukan)
│     ├─ contactMedium [n]: party_or_party_role_contact_medium
│     │  ├─ validFor: time_period
│     │  └─ geographicAddress: geographic_address_ref
│     ├─ otherName [n]: party_or_party_role_other_name
│     │  └─ validFor: time_period
│     ├─ individualIdentification [n]: party_or_party_role_individual_identification
│     │  ├─ validFor: time_period
│     │  └─ attachment: attachment_ref_or_value (isinya di atas)
│     ├─ disability [n]: party_or_party_role_disability
│     │  └─ validFor: time_period
│     ├─ languageAbility [n]: party_or_party_role_language_ability
│     │  └─ validFor: time_period
│     ├─ skill [n]: party_or_party_role_skill
│     │  └─ validFor: time_period
│     ├─ organizationIdentification [n]: party_or_party_role_organization_identification
│     │  ├─ validFor: time_period
│     │  └─ attachment: attachment_ref_or_value (isinya di atas)
│     ├─ organizationChildRelationship [n]: party_or_party_role_organization_child_relationship
│     │  └─ organization: organization_ref
│     ├─ characteristic [n]: party_or_party_role_characteristic
│     │  ├─ value [n]: party_or_party_role_characteristic_value
│     │  └─ characteristicRelationship [n]: party_or_party_role_characteristic_relationship
│     ├─ account [n]: account_ref
│     ├─ agreement [n]: agreement_ref
│     ├─ paymentMethod [n]: payment_method_ref
│     └─ creditProfile [n]: credit_profile
│        └─ validFor: time_period
├─ contactMedium [n]: contact_medium
│  ├─ validFor: time_period
│  └─ geographicAddress: geographic_address_ref
├─ otherName [n]: other_name_individual
│  └─ validFor: time_period
├─ individualIdentification [n]: individual_identification
│  ├─ validFor: time_period
│  └─ attachment: attachment_ref_or_value (isinya di atas)
├─ disability [n]: disability
│  └─ validFor: time_period
├─ languageAbility [n]: language_ability
│  └─ validFor: time_period
└─ skill [n]: skill
   └─ validFor: time_period

organization
├─ existsDuring: time_period
├─ organizationParentRelationship: organization_parent_relationship (isinya di atas)
├─ externalReference [n]: organization_external_reference
├─ partyCharacteristic [n]: organization_party_characteristic
│  ├─ value [n]: organization_party_characteristic_value
│  └─ characteristicRelationship [n]: organization_party_characteristic_relationship
├─ taxExemptionCertificate [n]: organization_tax_exemption_certificate
│  ├─ validFor: time_period
│  ├─ attachment: attachment_ref_or_value (isinya di atas)
│  └─ taxDefinition [n]: organization_tax_exemption_certificate_tax_definition
│     └─ validFor: time_period
├─ creditRating [n]: organization_credit_rating
│  └─ validFor: time_period
├─ relatedParty [n]: organization_related_party
│  └─ partyOrPartyRole: party_or_party_role (isinya di atas)
├─ contactMedium [n]: organization_contact_medium
│  ├─ validFor: time_period
│  └─ geographicAddress: geographic_address_ref
├─ otherName [n]: other_name_organization
│  └─ validFor: time_period
├─ organizationIdentification [n]: organization_identification
│  ├─ validFor: time_period
│  └─ attachment: attachment_ref_or_value (isinya di atas)
└─ organizationChildRelationship [n]: organization_child_relationship
   └─ organization: organization_ref
```

</details>

<details><summary><b>Katalog</b> (tmf620/5.0.0): 87 tabel</summary>

```text
category
├─ parent: category_ref
├─ validFor: time_period
├─ productOffering [n]: product_offering_ref
│  └─ bundledProductOfferingOption: bundled_product_offering_option
└─ subCategory [n]: category_sub_category

export_job

import_job

product_catalog
├─ validFor: time_period
├─ relatedParty [n]: related_party_ref_or_party_role_ref
│  └─ partyOrPartyRole: party_ref_or_party_role_ref
└─ category [n]: product_catalog_category

product_offering
├─ validFor: time_period
├─ serviceLevelAgreement: sla_ref
├─ serviceCandidate: service_candidate_ref
├─ resourceCandidate: resource_candidate_ref
├─ productSpecification: product_specification_ref (diperiksa ada)
│  └─ targetProductSchema: target_product_schema
├─ place [n]: place_ref
├─ channel [n]: channel_ref
├─ category [n]: product_offering_category
├─ productOfferingTerm [n]: product_offering_term
│  ├─ duration: duration
│  └─ validFor: time_period
├─ productOfferingPrice [n]: product_offering_price_ref_or_value
│  ├─ validFor: time_period
│  ├─ unitOfMeasure: quantity
│  ├─ price: money
│  ├─ bundledPopRelationship [n]: bundled_product_offering_price_relationship2
│  ├─ popRelationship [n]: product_offering_price_ref_or_value_pop_relationship
│  ├─ prodSpecCharValueUse [n]: product_specification_characteristic_value_use2
│  │  ├─ validFor: time_period
│  │  ├─ productSpecification: product_specification_ref (isinya di atas)
│  │  └─ productSpecCharacteristicValue [n]: characteristic_value_specification5
│  │     ├─ value [n]: characteristic_value_specification5_value
│  │     └─ validFor: time_period
│  ├─ productOfferingTerm [n]: product_offering_term2
│  │  ├─ duration: duration
│  │  └─ validFor: time_period
│  ├─ place [n]: product_offering_price_ref_or_value_place
│  ├─ policy [n]: product_offering_price_ref_or_value_policy
│  ├─ pricingLogicAlgorithm [n]: pricing_logic_algorithm2
│  │  └─ validFor: time_period
│  ├─ tax [n]: product_offering_price_ref_or_value_tax
│  │  └─ taxAmount: money
│  └─ externalIdentifier [n]: product_offering_price_ref_or_value_external_identifier
├─ agreement [n]: agreement_ref
├─ bundledProductOffering [n]: bundled_product_offering
│  └─ bundledProductOfferingOption: bundled_product_offering_option
├─ bundledGroupProductOffering [n]: bundled_group_product_offering
│  ├─ bundledGroupProductOfferingOption: bundled_group_product_offering_option
│  ├─ bundledProductOffering [n]: bundled_group_product_offering_bundled_product_offering
│  │  └─ bundledProductOfferingOption: bundled_product_offering_option
│  └─ bundledGroupProductOffering [n]: bundled_group_product_offering (tabel yang sama)
├─ attachment [n]: attachment_ref_or_value
│  ├─ size: quantity
│  └─ validFor: time_period
├─ marketSegment [n]: market_segment_ref
├─ productOfferingRelationship [n]: product_offering_relationship
│  └─ validFor: time_period
├─ productOfferingCharacteristic [n]: characteristic_specification
│  ├─ validFor: time_period
│  ├─ charSpecRelationship [n]: characteristic_specification_relationship
│  │  └─ validFor: time_period
│  └─ characteristicValueSpecification [n]: characteristic_value_specification
│     ├─ value [n]: characteristic_value_specification_value
│     └─ validFor: time_period
├─ prodSpecCharValueUse [n]: product_specification_characteristic_value_use
│  ├─ validFor: time_period
│  ├─ productSpecification: product_specification_ref (isinya di atas)
│  └─ productSpecCharacteristicValue [n]: characteristic_value_specification2
│     ├─ value [n]: characteristic_value_specification2_value
│     └─ validFor: time_period
├─ policy [n]: policy_ref
├─ allowedAction [n]: allowed_product_action
│  ├─ validFor: time_period
│  └─ channel [n]: allowed_product_action_channel
└─ externalIdentifier [n]: external_identifier

product_offering_price
├─ validFor: time_period
├─ unitOfMeasure: quantity
├─ price: money
├─ bundledPopRelationship [n]: bundled_product_offering_price_relationship
├─ popRelationship [n]: product_offering_price_relationship
├─ prodSpecCharValueUse [n]: product_offering_price_prod_spec_char_value_use
│  ├─ validFor: time_period
│  ├─ productSpecification: product_specification_ref (isinya di atas)
│  └─ productSpecCharacteristicValue [n]: characteristic_value_specification3
│     ├─ value [n]: characteristic_value_specification3_value
│     └─ validFor: time_period
├─ productOfferingTerm [n]: product_offering_price_product_offering_term
│  ├─ duration: duration
│  └─ validFor: time_period
├─ place [n]: product_offering_price_place
├─ policy [n]: product_offering_price_policy
├─ pricingLogicAlgorithm [n]: pricing_logic_algorithm
│  └─ validFor: time_period
├─ tax [n]: tax_item
│  └─ taxAmount: money
└─ externalIdentifier [n]: product_offering_price_external_identifier

product_specification
├─ validFor: time_period
├─ targetProductSchema: target_product_schema
├─ intentSpecification: intent_specification_ref
├─ category [n]: product_specification_category
├─ relatedParty [n]: product_specification_related_party
│  └─ partyOrPartyRole: party_ref_or_party_role_ref
├─ productSpecCharacteristic [n]: product_specification_product_spec_characteristic
│  ├─ validFor: time_period
│  ├─ charSpecRelationship [n]: characteristic_specification_relationship2
│  │  └─ validFor: time_period
│  └─ characteristicValueSpecification [n]: characteristic_value_specification4
│     ├─ value [n]: characteristic_value_specification4_value
│     └─ validFor: time_period
├─ serviceSpecification [n]: service_specification_ref
├─ bundledProductSpecification [n]: bundled_product_specification
├─ productSpecificationRelationship [n]: product_specification_relationship
│  ├─ validFor: time_period
│  └─ characteristic [n]: product_specification_relationship_characteristic
│     ├─ validFor: time_period
│     ├─ charSpecRelationship [n]: characteristic_specification_relationship3
│     │  └─ validFor: time_period
│     └─ characteristicValueSpecification [n]: characteristic_value_specification6
│        ├─ value [n]: characteristic_value_specification6_value
│        └─ validFor: time_period
├─ resourceSpecification [n]: resource_specification_ref
├─ attachment [n]: product_specification_attachment
│  ├─ size: quantity
│  └─ validFor: time_period
├─ policy [n]: product_specification_policy
└─ externalIdentifier [n]: product_specification_external_identifier
```

</details>

<details><summary><b>Pesanan</b> (tmf622/5.0.0): 109 tabel</summary>

```text
cancel_product_order
└─ productOrder: product_order_ref (diperiksa ada)

product_order
├─ billingAccount: billing_account_ref
├─ agreement [n]: agreement_ref
├─ channel [n]: related_channel
│  └─ channel: channel_ref
├─ externalId [n]: external_identifier
├─ note [n]: note
├─ orderTotalPrice [n]: order_price
│  ├─ productOfferingPrice: product_offering_price_ref
│  ├─ billingAccount: billing_account_ref
│  ├─ price: price
│  │  ├─ dutyFreeAmount: money
│  │  └─ taxIncludedAmount: money
│  └─ priceAlteration [n]: price_alteration
│     ├─ productOfferingPrice: product_offering_price_ref
│     └─ price: price (isinya di atas)
├─ payment [n]: payment_ref
├─ orderRelationship [n]: order_relationship
├─ productOfferingQualification [n]: product_offering_qualification_ref
├─ quote [n]: quote_ref
├─ productOrderErrorMessage [n]: product_order_error_message
│  └─ productOrderItem [n]: product_order_item_ref
├─ productOrderJeopardyAlert [n]: product_order_jeopardy_alert
│  └─ productOrderItem [n]: product_order_jeopardy_alert_product_order_item
├─ productOrderMilestone [n]: product_order_milestone
│  └─ productOrderItem [n]: product_order_milestone_product_order_item
├─ productOrderItem [n]: product_order_item
│  ├─ appointment: appointment_ref
│  ├─ billingAccount: billing_account_ref
│  ├─ product: product_ref_or_value
│  │  ├─ billingAccount: billing_account_ref
│  │  ├─ productOffering: product_offering_ref
│  │  ├─ productSpecification: product_specification_ref
│  │  │  └─ targetProductSchema: target_product_schema
│  │  ├─ intent: intent_ref_or_value
│  │  │  ├─ validFor: time_period
│  │  │  ├─ intentSpecification: intent_ref_or_value_intent_specification_ref
│  │  │  ├─ expression: expression
│  │  │  ├─ intentRelationship [n]: entity_relationship
│  │  │  │  ├─ validFor: time_period
│  │  │  │  └─ associationSpec: intent_ref_or_value_intent_specification_ref
│  │  │  ├─ characteristic [n]: intent_ref_or_value_characteristic
│  │  │  │  ├─ value [n]: intent_ref_or_value_characteristic_value
│  │  │  │  └─ characteristicRelationship [n]: intent_ref_or_value_characteristic_relationship
│  │  │  ├─ relatedParty [n]: intent_ref_or_value_related_party
│  │  │  │  └─ partyOrPartyRole: party_ref_or_party_role_ref
│  │  │  └─ attachment [n]: attachment_ref_or_value
│  │  │     ├─ size: quantity
│  │  │     └─ validFor: time_period
│  │  ├─ agreementItem [n]: agreement_item_ref
│  │  ├─ productCharacteristic [n]: characteristic
│  │  │  ├─ value [n]: characteristic_value
│  │  │  └─ characteristicRelationship [n]: characteristic_relationship
│  │  ├─ productOrderItem [n]: related_order_item
│  │  ├─ productPrice [n]: product_price
│  │  │  ├─ productOfferingPrice: product_offering_price_ref
│  │  │  ├─ price: price (isinya di atas)
│  │  │  └─ priceAlteration [n]: product_price_alteration
│  │  │     ├─ productOfferingPrice: product_offering_price_ref
│  │  │     └─ price: price (isinya di atas)
│  │  ├─ productRelationship [n]: product_relationship
│  │  ├─ productTerm [n]: product_term
│  │  │  ├─ duration: duration
│  │  │  └─ validFor: time_period
│  │  ├─ realizingResource [n]: resource_ref
│  │  ├─ realizingService [n]: service_ref
│  │  ├─ relatedParty [n]: related_party_or_party_role
│  │  │  └─ partyOrPartyRole: party_or_party_role
│  │  │     ├─ existsDuring: time_period
│  │  │     ├─ organizationParentRelationship: organization_parent_relationship
│  │  │     │  └─ organization: organization_ref
│  │  │     ├─ engagedParty: party_ref
│  │  │     ├─ partyRoleSpecification: party_role_specification_ref
│  │  │     ├─ validFor: time_period
│  │  │     ├─ externalReference [n]: party_or_party_role_external_reference
│  │  │     ├─ partyCharacteristic [n]: party_or_party_role_party_characteristic
│  │  │     │  ├─ value [n]: party_or_party_role_party_characteristic_value
│  │  │     │  └─ characteristicRelationship [n]: party_or_party_role_party_characteristic_relationship
│  │  │     ├─ taxExemptionCertificate [n]: tax_exemption_certificate
│  │  │     │  ├─ validFor: time_period
│  │  │     │  ├─ attachment: tax_exemption_certificate_attachment
│  │  │     │  │  ├─ size: quantity
│  │  │     │  │  └─ validFor: time_period
│  │  │     │  └─ taxDefinition [n]: tax_definition
│  │  │     │     └─ validFor: time_period
│  │  │     ├─ creditRating [n]: party_credit_profile
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ relatedParty [n]: party_or_party_role_related_party
│  │  │     │  └─ partyOrPartyRole: party_ref_or_party_role_ref (hanya rujukan)
│  │  │     ├─ contactMedium [n]: contact_medium
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ otherName [n]: party_or_party_role_other_name
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ individualIdentification [n]: individual_identification
│  │  │     │  ├─ validFor: time_period
│  │  │     │  └─ attachment: tax_exemption_certificate_attachment (isinya di atas)
│  │  │     ├─ disability [n]: disability
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ languageAbility [n]: language_ability
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ skill [n]: skill
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ organizationIdentification [n]: organization_identification
│  │  │     │  ├─ validFor: time_period
│  │  │     │  └─ attachment: tax_exemption_certificate_attachment (isinya di atas)
│  │  │     ├─ organizationChildRelationship [n]: organization_child_relationship
│  │  │     │  └─ organization: organization_ref
│  │  │     ├─ characteristic [n]: party_or_party_role_characteristic
│  │  │     │  ├─ value [n]: party_or_party_role_characteristic_value
│  │  │     │  └─ characteristicRelationship [n]: party_or_party_role_characteristic_relationship
│  │  │     ├─ account [n]: account_ref
│  │  │     ├─ agreement [n]: party_or_party_role_agreement
│  │  │     ├─ paymentMethod [n]: payment_method_ref
│  │  │     └─ creditProfile [n]: credit_profile
│  │  │        └─ validFor: time_period
│  │  ├─ place [n]: related_place_ref_or_value
│  │  │  └─ place: place_ref_or_value
│  │  │     ├─ geographicLocation: geographic_location_ref_or_value
│  │  │     │  └─ bbox [n]: geographic_location_ref_or_value_bbox
│  │  │     ├─ bbox [n]: place_ref_or_value_bbox
│  │  │     ├─ relatedParty [n]: place_ref_or_value_related_party
│  │  │     │  └─ partyOrPartyRole: party_or_party_role (isinya di atas)
│  │  │     ├─ externalIdentifier [n]: place_ref_or_value_external_identifier
│  │  │     ├─ calendar [n]: calendar_period
│  │  │     │  └─ hourPeriod [n]: hour_period
│  │  │     ├─ siteRelationship [n]: geographic_site_relationship
│  │  │     │  └─ validFor: time_period
│  │  │     ├─ countryCode [n]: standard_identifier
│  │  │     ├─ geographicSubAddress [n]: geographic_sub_address
│  │  │     │  └─ subUnit [n]: geographic_sub_address_unit
│  │  │     └─ place [n]: place_ref_or_value (tabel yang sama)
│  │  └─ product [n]: product_ref_or_value (tabel yang sama)
│  ├─ productOffering: product_offering_ref
│  ├─ productOfferingQualificationItem: product_offering_qualification_item_ref
│  ├─ quoteItem: quote_item_ref
│  ├─ itemPrice [n]: product_order_item_price
│  │  ├─ productOfferingPrice: product_offering_price_ref
│  │  ├─ billingAccount: billing_account_ref
│  │  ├─ price: price (isinya di atas)
│  │  └─ priceAlteration [n]: product_order_item_price_alteration
│  │     ├─ productOfferingPrice: product_offering_price_ref
│  │     └─ price: price (isinya di atas)
│  ├─ itemTerm [n]: order_term
│  │  └─ duration: duration
│  ├─ itemTotalPrice [n]: product_order_item_total_price
│  │  ├─ productOfferingPrice: product_offering_price_ref
│  │  ├─ billingAccount: billing_account_ref
│  │  ├─ price: price (isinya di atas)
│  │  └─ priceAlteration [n]: product_order_item_total_price_alteration
│  │     ├─ productOfferingPrice: product_offering_price_ref
│  │     └─ price: price (isinya di atas)
│  ├─ note [n]: product_order_item_note
│  ├─ payment [n]: product_order_item_payment
│  ├─ productOrderItemRelationship [n]: order_item_relationship
│  ├─ qualification [n]: product_order_item_qualification
│  └─ productOrderItem [n]: product_order_item (tabel yang sama)
└─ relatedParty [n]: related_party_ref_or_party_role_ref
   └─ partyOrPartyRole: party_ref_or_party_role_ref
```

</details>

<details><summary><b>Stok</b> (tmf687/4.0.0): 59 tabel</summary>

```text
product_stock
├─ maxStockLevel: quantity
├─ minStockLevel: quantity
├─ place: related_place_ref_or_value
├─ productStockLevel: quantity
├─ reorderQuantity: quantity
├─ stockLevelAlert: quantity
├─ stockedProduct: product_ref_or_value
│  ├─ billingAccount: billing_account_ref
│  ├─ productOffering: product_offering_ref
│  ├─ productSpecification: product_specification_ref
│  │  └─ targetProductSchema: target_product_schema
│  ├─ agreement [n]: agreement_item_ref
│  ├─ place [n]: product_ref_or_value_place
│  ├─ productCharacteristic [n]: characteristic
│  │  ├─ value [n]: characteristic_value
│  │  └─ characteristicRelationship [n]: characteristic_relationship
│  ├─ productOrderItem [n]: related_product_order_item
│  ├─ productPrice [n]: product_price
│  │  ├─ billingAccount: billing_account_ref
│  │  ├─ price: price
│  │  │  ├─ dutyFreeAmount: money
│  │  │  └─ taxIncludedAmount: money
│  │  ├─ productOfferingPrice: product_offering_price_ref
│  │  └─ productPriceAlteration [n]: price_alteration
│  │     ├─ price: price (isinya di atas)
│  │     └─ productOfferingPrice: product_offering_price_ref
│  ├─ productRelationship [n]: product_relationship
│  │  └─ product: product_ref (hanya rujukan)
│  ├─ productTerm [n]: product_term
│  │  ├─ duration: quantity
│  │  └─ validFor: time_period
│  ├─ realizingResource [n]: product_ref_or_value_realizing_resource
│  ├─ realizingService [n]: service_ref
│  ├─ relatedParty [n]: product_ref_or_value_related_party
│  └─ product [n]: product_ref_or_value (tabel yang sama)
├─ channel [n]: channel_ref
├─ marketSegment [n]: market_segment_ref
├─ productStockRelationship [n]: product_stock_relationship
│  └─ stockLevel: product_stock_ref
├─ relatedParty [n]: related_party
└─ resource [n]: resource_ref

adjust_product_stock
└─ adjustProductStockItem [n]: adjust_product_stock_item
   ├─ adjustProductStockQuantity: quantity
   └─ productStockTarget: product_stock_ref

check_product_stock
├─ place: place_ref_or_value
├─ checkProductStockItem [n]: check_product_stock_item
│  ├─ checkedProductStock: product_stock_value
│  │  ├─ maxStockLevel: quantity
│  │  ├─ minStockLevel: quantity
│  │  ├─ place: related_place_ref_or_value
│  │  ├─ productStockLevel: quantity
│  │  ├─ reorderQuantity: quantity
│  │  ├─ stockLevelAlert: quantity
│  │  ├─ stockedProduct: product_ref_or_value (isinya di atas)
│  │  ├─ channel [n]: product_stock_value_channel
│  │  ├─ marketSegment [n]: product_stock_value_market_segment
│  │  ├─ productStockRelationship [n]: product_stock_value_product_stock_relationship
│  │  │  └─ stockLevel: product_stock_ref
│  │  ├─ relatedParty [n]: product_stock_value_related_party
│  │  └─ resource [n]: product_stock_value_resource
│  ├─ requestedQuantity: quantity
│  └─ alternate [n]: alternate_product_stock
│     ├─ alternatePlace: place_ref_or_value
│     ├─ alternateProduct: product_ref_or_value (isinya di atas)
│     ├─ alternateQuantity: quantity
│     └─ alternateStock: product_stock_ref
└─ relatedParty [n]: check_product_stock_related_party

reserve_product_stock
├─ place: related_place_ref_or_value
├─ validFor: time_period
├─ channel [n]: reserve_product_stock_channel
├─ marketSegment [n]: reserve_product_stock_market_segment
├─ relatedEntity [n]: related_entity
├─ relatedParty [n]: reserve_product_stock_related_party
└─ reserveProductStockItem [n]: reserve_product_stock_item
   ├─ productStockRequested: product_stock_ref
   ├─ productStockReserved: product_stock_ref
   ├─ quantityRequested: quantity
   ├─ quantityReserved: quantity
   └─ requestedProduct: product_ref_or_value (isinya di atas)

query_product_stock
├─ searchCriteria: product_stock_value (isinya di atas)
├─ queryProductStockItem [n]: query_product_stock_item
│  ├─ maxStockLevel: quantity
│  ├─ minStockLevel: quantity
│  ├─ place: related_place_ref_or_value
│  ├─ productStockLevel: quantity
│  ├─ reorderQuantity: quantity
│  ├─ stockLevelAlert: quantity
│  ├─ stockedProduct: product_ref_or_value (isinya di atas)
│  ├─ channel [n]: query_product_stock_item_channel
│  ├─ marketSegment [n]: query_product_stock_item_market_segment
│  ├─ productStockRelationship [n]: query_product_stock_item_product_stock_relationship
│  │  └─ stockLevel: product_stock_ref
│  ├─ relatedParty [n]: query_product_stock_item_related_party
│  └─ resource [n]: query_product_stock_item_resource
└─ relatedParty [n]: query_product_stock_related_party
```

</details>

<details><summary><b>Tagihan</b> (tmf678/5.0.0): 25 tabel</summary>

```text
applied_customer_billing_rate
├─ bill: customer_bill_ref (diperiksa ada)
├─ periodCoverage: time_period
├─ taxExcludedAmount: money
├─ taxIncludedAmount: money
├─ billingAccount: billing_account_ref
├─ product: product_ref
├─ appliedTax [n]: applied_billing_tax_rate
│  └─ taxAmount: money
└─ characteristic [n]: characteristic
   ├─ value [n]: characteristic_value
   └─ characteristicRelationship [n]: characteristic_relationship

bill_cycle
├─ BillCycleSpecification: bill_cycle_specification_ref
└─ validFor: time_period

customer_bill
├─ amountDue: money
├─ billingAccount: billing_account_ref
├─ billingPeriod: time_period
├─ billCycle: bill_cycle_ref (diperiksa ada)
├─ financialAccount: financial_account_ref
├─ paymentMethod: payment_method_ref
├─ remainingAmount: money
├─ taxExcludedAmount: money
├─ taxIncludedAmount: money
├─ appliedPayment [n]: applied_payment
│  ├─ appliedAmount: money
│  └─ payment: payment_ref
├─ billDocument [n]: attachment_ref_or_value
│  ├─ size: quantity
│  └─ validFor: time_period
├─ relatedParty [n]: related_party_ref_or_party_role_ref
│  └─ partyOrPartyRole: party_ref_or_party_role_ref
└─ taxItem [n]: tax_item
   └─ taxAmount: money

customer_bill_on_demand
├─ billingAccount: billing_account_ref
├─ customerBill: customer_bill_ref (diperiksa ada)
└─ relatedParty: customer_bill_on_demand_related_party_ref
   └─ partyOrPartyRole: party_ref_or_party_role_ref
```

</details>

## 2. Semua spec: 130 spec, 6459 tabel, 782 kolom JSON

Kolom JSON hanya untuk objek yang atributnya tidak disebut spec, kecuali disebut lain. Nilai yang bukan objek (teks, angka, ya/tidak, dan daftarnya) selalu punya kolom dan baris sendiri.

| Spec | Tabel | Kolom JSON | Atribut yang bisa berisi JSON | Hanya rujukan, karena spec berulang di sana |
|---|---|---|---|---|
| tmf620/4.1.0 | 57 | 6 | `productSpecCharacteristicValue.value` |  |
| tmf620/5.0.0 | 87 | 12 | `productSpecCharacteristicValue.value`, `characteristicValueSpecification.value` |  |
| tmf621/4.0.0 | 10 | 0 | tidak ada |  |
| tmf621/5.0.0 | 23 | 4 | `troubleTicketCharacteristic.value`, `characteristicValueSpecification.value` |  |
| tmf622/4.0.0 | 47 | 2 | `productCharacteristic.value` | `ProductOrder.productOrderItem.product.productRelationship.product` |
| tmf622/5.0.0 | 109 | 8 | `characteristic.value`, `productCharacteristic.value`, `partyCharacteristic.value` | `ProductOrder.productOrderItem.product.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf623/2.0.0 | 11 | 0 | tidak ada |  |
| tmf628/5.0.0 | 144 | 8 | `PerformanceMeasurement.tag`, `relatedMeasurement.tag`, `performanceIndicatorValue.tag`, `performanceIndicatorGroupValue.tag`, `observedGroupValue.tag` | `DataAccessEndpoint.supportingResource.resourceRelationship.resource`, `DataAccessEndpoint.resourceRelationship.resource.resourceRelationship.resource`, `MeasurementCollectionJob.dataAccessEndpoint.supportingResource.resourceRelationship.resource`, `PerformanceMeasurement.relatedMeasurement.relatedMeasurement.relatedMeasurement.relatedMeasurement` |
| tmf629/4.0.0 | 12 | 2 | `characteristic.value` |  |
| tmf629/5.0.0 | 43 | 6 | `characteristic.value`, `partyCharacteristic.value` | `Customer.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf632/4.0.0 | 32 | 4 | `partyCharacteristic.value` |  |
| tmf632/5.0.0 | 61 | 8 | `partyCharacteristic.value`, `characteristic.value` | `Individual.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf633/4.0.0 | 34 | 4 | `featureSpecCharacteristicValue.value`, `characteristicValueSpecification.value` |  |
| tmf634/4.1.0 | 34 | 6 | `featureSpecCharacteristicValue.value`, `resourceSpecCharacteristicValue.value` |  |
| tmf634/5.0.0 | 45 | 0 | tidak ada |  |
| tmf635/4.0.0 | 22 | 4 | `usageCharacteristic.value`, `characteristicValueSpecification.value` |  |
| tmf635/5.0.0 | 16 | 2 | `usageCharacteristic.value` |  |
| tmf637/4.0.0 | 49 | 6 | `productCharacteristic.value` | `Product.product.productRelationship.product`, `Product.productRelationship.product.productRelationship.product` |
| tmf637/5.0.0 | 89 | 10 | `characteristic.value`, `productCharacteristic.value`, `partyCharacteristic.value` | `Product.product.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf638/4.0.0 | 63 | 18 | `featureCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value` | `Service.serviceRelationship.service.serviceRelationship.service`, `Service.supportingService.serviceRelationship.service` |
| tmf638/5.0.0 | 119 | 24 | `characteristic.value`, `featureCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value`, `partyCharacteristic.value` | `Service.serviceRelationship.service.serviceRelationship.service`, `Service.serviceRelationship.service.place.place.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole`, `Service.supportingService.serviceRelationship.service` |
| tmf639/4.0.0 | 33 | 8 | `featureCharacteristic.value`, `resourceCharacteristic.value` | `Resource.resourceRelationship.resource.resourceRelationship.resource` |
| tmf639/5.0.0 | 68 | 16 | `resourceRelationshipCharacteristic.value`, `resourceCharacteristic.value`, `featureCharacteristic.value`, `autoModification.value` |  |
| tmf640/4.0.0 | 68 | 18 | `featureCharacteristic.value`, `serviceCharacteristic.value`, `ServiceRelationshipCharacteristic.value` | `Service.serviceRelationship.service.serviceRelationship.service`, `Service.supportingService.serviceRelationship.service` |
| tmf641/4.1.0 | 42 | 6 | `featureCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value` | `ServiceOrder.serviceOrderItem.service.serviceRelationship.service` |
| tmf642/4.0.0 | 94 | 0 | tidak ada |  |
| tmf642/5.0.0 | 96 | 0 | tidak ada |  |
| tmf644/4.0.0 | 35 | 8 | `partyPrivacyProfileCharacteristic.value`, `partyPrivacyProfileSpecCharacteristicValue.value`, `characteristic.value` |  |
| tmf644/5.0.0 | 51 | 8 | `characteristic.value`, `characterisitc.value`, `characteristicValueSpecification.value` |  |
| tmf645/4.0.0 | 36 | 6 | `featureCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value` | `CheckServiceQualification.serviceQualificationItem.service.serviceRelationship.service` |
| tmf645/5.0.0 | 120 | 16 | `characteristic.value`, `featureCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value`, `expression.expressionValue` (objek di satu bentuk, bukan objek di bentuk lain), `expressionValue.value` (objek di satu bentuk, bukan objek di bentuk lain), `geoJson.coordinates` (daftar di dalam daftar (koordinat): hanya bermakna sebagai satu kesatuan), `coordinates.value` (daftar di dalam daftar (koordinat): hanya bermakna sebagai satu kesatuan) | `CheckServiceQualification.serviceQualificationItem.service.serviceRelationship.service`, `CheckServiceQualification.serviceQualificationItem.service.place.place.geographicSite.place` |
| tmf646/4.0.0 | 16 | 0 | tidak ada |  |
| tmf648/4.0.0 | 46 | 2 | `productCharacteristic.value` | `Quote.quoteItem.product.productRelationship.product` |
| tmf649/5.0.0 | 23 | 2 | `algorithmParams.value` |  |
| tmf651/4.0.0 | 21 | 4 | `characteristic.value`, `specCharacteristicValue.value` |  |
| tmf652/4.0.0 | 25 | 4 | `resourceCharacteristic.value`, `resourceRelationshipCharacteristic.value` |  |
| tmf653/4.2.0 | 32 | 6 | `characteristic.value`, `testMeasure.value`, `value.value`, `characteristicValueSpecification.value` |  |
| tmf654/4.0.0 | 39 | 0 | tidak ada |  |
| tmf655/4.0.0 | 46 | 8 | `changeRequestRelationshipCharacteristic.value`, `changeRequestCharacteristic.value` | `ChangeRequest.changeRelationship.changeRequest.changeRelationship.changeRequest` |
| tmf656/4.0.0 | 47 | 10 | `characteristic.value`, `ServiceProblemEventRecord.notification`, `notification.value` |  |
| tmf656/5.0.0 | 58 | 0 | tidak ada |  |
| tmf657/4.0.0 | 7 | 0 | tidak ada |  |
| tmf658/4.0.0 | 224 | 32 | `partyCharacteristic.value`, `characteristic.value`, `usageCharacteristic.value`, `LoyaltyExecutionPoint.actionAttributes`, `LoyaltyExecutionPoint.body`, `LoyaltyExecutionPoint.headers`, `actionAttributes.value`, `body.value`, `headers.value`, `productCharacteristic.value`, `featureCharacteristic.value`, `characteristicValueSpecification.value` | `LoyaltyBurn.payer.partyOrPartyRole.relatedParty.partyOrPartyRole`, `LoyaltyProgramProduct.product.place.place.geographicSite.place` |
| tmf662/4.0.0 | 31 | 2 | `characteristicValueSpecification.value` |  |
| tmf663/4.0.0 | 37 | 2 | `productCharacteristic.value` | `ShoppingCart.cartItem.product.productRelationship.product` |
| tmf663/5.0.0 | 88 | 8 | `characteristic.value`, `productCharacteristic.value`, `partyCharacteristic.value` | `ShoppingCart.cartItem.product.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf664/4.0.0 | 64 | 14 | `featureCharacteristic.value`, `autoModification.value`, `resourceCharacteristic.value`, `additionalParms.value`, `characteristics.value` | `ResourceFunction.resourceRelationship.resource.resourceRelationship.resource` |
| tmf666/4.0.0 | 46 | 0 | tidak ada |  |
| tmf666/5.0.0 | 52 | 0 | tidak ada |  |
| tmf667/4.0.0 | 32 | 6 | `characteristicValueSpecification.value`, `characteristic.value` |  |
| tmf667/5.0.0 | 27 | 4 | `characteristic.value`, `characteristicValueSpecification.value` |  |
| tmf668/4.0.0 | 17 | 2 | `characteristic.value` |  |
| tmf669/4.0.0 | 12 | 2 | `characteristic.value` |  |
| tmf669/5.0.0 | 56 | 8 | `characteristic.value`, `partyCharacteristic.value`, `characteristicValueSpecification.value` | `PartyRole.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf670/4.0.0 | 5 | 0 | tidak ada |  |
| tmf671/4.1.0 | 9 | 0 | tidak ada |  |
| tmf672/4.0.0 | 9 | 0 | tidak ada |  |
| tmf672/5.1.0 | 34 | 8 | `characteristicValueSpecification.value`, `managedAssetGroup.entityType`, `entityType.value` |  |
| tmf673/4.0.0 | 10 | 0 | tidak ada |  |
| tmf674/4.0.0 | 7 | 0 | tidak ada |  |
| tmf674/5.0.0 | 29 | 2 | `featureCharacteristic.value` |  |
| tmf675/4.0.0 | 10 | 0 | tidak ada |  |
| tmf676/4.0.0 | 12 | 0 | tidak ada |  |
| tmf677/4.0.0 | 59 | 0 | tidak ada | `QueryUsageConsumption.searchCriteria.bucketRefOrValue.bucketRelationship.bucketRefOrValue.bucketRelationship.bucketRefOrValue` |
| tmf677/5.0.0 | 81 | 18 | `characteristic.value` | `QueryUsageConsumption.searchCriteria.bucket.bucketRelationship.bucket`, `QueryUsageConsumption.usageConsumption.bucket.bucketRelationship.bucket`, `UsageConsumptionReport.bucket.bucketRelationship.bucket` |
| tmf677/5.1.0 | 81 | 18 | `characteristic.value` | `QueryUsageConsumption.searchCriteria.bucket.bucketRelationship.bucket`, `QueryUsageConsumption.usageConsumption.bucket.bucketRelationship.bucket`, `UsageConsumptionReport.bucket.bucketRelationship.bucket` |
| tmf678/4.0.0 | 21 | 2 | `characteristic.value` |  |
| tmf678/5.0.0 | 25 | 2 | `characteristic.value` |  |
| tmf679/4.0.0 | 35 | 2 | `productCharacteristic.value` | `ProductOfferingQualification.productOfferingQualificationItem.product.productRelationship.product` |
| tmf679/5.0.0 | 129 | 12 | `characteristic.value`, `productCharacteristic.value`, `partyCharacteristic.value`, `featureCharacteristic.value` | `CheckProductOfferingQualification.checkProductOfferingQualificationItem.product.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole`, `CheckProductOfferingQualification.checkProductOfferingQualificationItem.product.place.place.geographicSite.place` |
| tmf680/4.0.0 | 34 | 2 | `productCharacteristic.value` | `QueryProductRecommendation.recommendationItem.product.productRelationship.product` |
| tmf681/4.0.0 | 10 | 2 | `characteristic.value` |  |
| tmf683/4.0.0 | 14 | 0 | tidak ada |  |
| tmf683/5.0.0 | 46 | 0 | tidak ada | `PartyInteraction.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf684/1.0.0 | 8 | 0 | tidak ada |  |
| tmf685/3.0.0 | – | – | tidak bisa dibaca: Token "int" does not exist. | |
| tmf686/4.0.0 | 40 | 9 | `vertexCharacteristic.value`, `edgeCharacteristic.value`, `vertexSpecCharacteristicValue.value`, `edgeSpecCharacteristicValue.value`, `queryMatch.value` |  |
| tmf687/4.0.0 | 59 | 2 | `productCharacteristic.value` | `ProductStock.stockedProduct.productRelationship.product` |
| tmf688/4.0.0 | 9 | 4 | `Event.event`, `event.value`, `analyticCharacteristic.value` |  |
| tmf689/5.0.0 | 150 | 20 | `characteristic.value`, `partyCharacteristic.value`, `featureCharacteristic.value`, `resourceRelationshipCharacteristic.value`, `resourceCharacteristic.value` | `PortabilityOrder.donor.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf691/5.0.0 | 58 | 0 | tidak ada | `Userinfo.address.geographicSite.place.geographicSite` |
| tmf696/4.0.0 | 21 | 6 | `characteristic.value` |  |
| tmf699/4.0.0 | 16 | 0 | tidak ada |  |
| tmf699/5.0.0 | 35 | 0 | tidak ada |  |
| tmf700/4.0.0 | 149 | 0 | tidak ada | `ShippingOrder.relatedShippingOrder.relatedShippingOrder`, `ShippingOrder.placeFrom.place.geographicSite.place`, `ShippingOrder.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf701/4.1.0 | 49 | 4 | `characteristic.value`, `characteristicValueSpecification.value` |  |
| tmf702/4.0.0 | 38 | 8 | `featureCharacteristic.value`, `resourceCharacteristic.value` | `Resource.resourceRelationship.resource.resourceRelationship.resource` |
| tmf703/4.0.0 | 7 | 0 | tidak ada |  |
| tmf704/4.0.0 | 22 | 2 | `characteristic.value` |  |
| tmf705/4.0.0 | 27 | 2 | `characteristic.value` |  |
| tmf706/4.0.0 | 17 | 2 | `characteristic.value` |  |
| tmf707/4.0.0 | 29 | 0 | tidak ada |  |
| tmf708/4.0.0 | 28 | 0 | tidak ada |  |
| tmf709/4.0.0 | 12 | 2 | `characteristic.value` |  |
| tmf710/4.0.0 | 12 | 2 | `characteristic.value` |  |
| tmf711/4.0.0 | 68 | 12 | `characteristicValueSpecification.value`, `characteristic.value`, `productCharacteristic.value` | `Shipment.shipmentItem.product.productRelationship.product` |
| tmf713/4.0.0 | 83 | 16 | `workCharacteristic.value`, `workRelationshipCharacteristic.value`, `partyCharacteristic.value`, `characteristicValueSpecification.value` | `Work.work.workRelationship.work`, `Work.workRelationship.work.workRelationship.work` |
| tmf714/4.0.0 | 54 | 6 | `workCharacteristic.value`, `workRelationshipCharacteristic.value`, `partyCharacteristic.value` | `CheckWorkQualification.workQualificationItem.work.workRelationship.work` |
| tmf715/4.0.0 | 135 | 24 | `productCharacteristic.value`, `featureCharacteristic.value`, `resourceCharacteristic.value`, `characteristic.value`, `characteristicValueSpecification.value`, `specCharacteristicValue.value` | `Warranty.appliesToProduct.productRelationship.product`, `Warranty.appliesToResource.resourceRelationship.resource`, `Warranty.warranty.appliesToProduct.productRelationship.product`, `Warranty.warranty.appliesToResource.resourceRelationship.resource` |
| tmf716/4.0.0 | 34 | 4 | `featureCharacteristic.value`, `resourceCharacteristic.value` | `ResourceReservation.reservationItem.resource.resourceRelationship.resource` |
| tmf717/4.0.0 | 159 | 12 | `partyCharacteristic.value`, `characteristic.value`, `productCharacteristic.value`, `featureCharacteristic.value` | `Customer360.customer.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf720/4.0.0 | 11 | 0 | tidak ada |  |
| tmf724/4.0.0 | 13 | 2 | `extensionInfo.value` |  |
| tmf725/4.0.0 | 24 | 2 | `characteristicValueSpecification.value` |  |
| tmf727/4.0.0 | 26 | 0 | tidak ada |  |
| tmf728/5.0.0 | 42 | 12 | `dunningActionEntity.dunningCustomerBill`, `dunningActionEntity.dunningFee`, `dunningActionEntity.dunningProductOrder`, `dunningCustomerBill.value`, `dunningFee.value`, `dunningProductOrder.value`, `argument.jsonSchema`, `argument.value` | `DunningRule.dunningCondition.statement.argument.resolver.constraint.statement`, `DunningRule.dunningCondition.statement.argument.resolver.constraint.condition.statement`, `DunningRule.dunningCondition.condition.statement.argument.resolver.constraint.statement`, `DunningRule.dunningCondition.condition.statement.argument.resolver.constraint.condition` |
| tmf730/4.0.0 | 53 | 14 | `featureCharacteristic.value`, `resourceCharacteristic.value`, `featureSpecCharacteristicValue.value`, `resourceSpecCharacteristicValue.value` | `Resource.resourceRelationship.resource.resourceRelationship.resource` |
| tmf735/5.0.0 | 16 | 0 | tidak ada |  |
| tmf736/5.0.0 | 7 | 0 | tidak ada |  |
| tmf737/5.0.0 | 19 | 0 | tidak ada |  |
| tmf738/5.0.0 | 15 | 0 | tidak ada |  |
| tmf759/5.0.0 | 114 | 18 | `resourceRelationshipCharacteristic.value`, `resourceCharacteristic.value`, `featureCharacteristic.value` | `CloudApplication.resourceRelationship.resource.resourceRelationship.resource` |
| tmf760/5.0.0 | 121 | 14 | `contextCharacteristic.value`, `characteristic.value`, `productCharacteristic.value`, `partyCharacteristic.value`, `characteristicValue.value` | `CheckProductConfiguration.checkProductConfigurationItem.productConfiguration.product.relatedParty.partyOrPartyRole.relatedParty.partyOrPartyRole` |
| tmf764/5.0.0 | 45 | 8 | `costRelationshipCharacteristic.value`, `costItemRelationshipCharacteristic.value` |  |
| tmf767/5.0.0 | 12 | 2 | `characteristicValueSpecification.value` |  |
| tmf768/5.0.0 | 21 | 4 | `characteristic.value`, `characteristicValueSpecification.value` |  |
| tmf771/5.0.0 | 19 | 0 | tidak ada |  |
| tmf777/5.0.0 | 131 | 20 | `featureCharacteristic.value`, `characteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value`, `geoJson.coordinates` (daftar di dalam daftar (koordinat): hanya bermakna sebagai satu kesatuan), `coordinates.value` (daftar di dalam daftar (koordinat): hanya bermakna sebagai satu kesatuan) | `Outage.affectedLocation.place.geographicSite.place`, `Outage.affectedService.serviceRelationship.service`, `Outage.restoredService.serviceRelationship.service` |
| tmf908/4.0.0 | 61 | 8 | `resourceSpecCharacteristicValue.value`, `IotDataEvent.event`, `event.value`, `IotManagementEvent.event` |  |
| tmf909/4.2.0 | 104 | 16 | `serviceCharacteristic.value`, `extensionInfo.value`, `serviceSpecCharacteristicValue.value`, `characteristic.value`, `testMeasure.value`, `value.value` |  |
| tmf910/1.0.0 | 144 | 0 | tidak ada | `POST_REQ_ProductOrder.orderItem.product.productRelationship.product.productRelationship.product` |
| tmf914/4.0.0 | 198 | 42 | `featureCharacteristic.value`, `resourceCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value`, `characteristic.value`, `featureSpecCharacteristicValue.value`, `characteristicValueSpecification.value`, `testMeasure.value`, `value.value` | `IotService.dataAccessEndPoint.resourceRelationship.resource.resourceRelationship.resource`, `IotService.serviceRelationship.service.serviceRelationship.service`, `IotService.supportingService.serviceRelationship.service` |
| tmf915/4.0.0 | 151 | 48 | `characteristicValueSpecification.value`, `aiModelSpecification.deploymentRecord`, `aiModelSpecification.inheritedModel`, `aiModelSpecification.modelContractVersionHistory`, `aiModelSpecification.modelDataSheet`, `aiModelSpecification.modelEvaluationData`, `aiModelSpecification.modelSpecificationHistory`, `aiModelSpecification.modelTrainingData`, `featureSpecCharacteristicValue.value`, `featureCharacteristic.value`, `serviceCharacteristic.value`, `serviceRelationshipCharacteristic.value`, `AiModelSpecification.deploymentRecord`, `AiModelSpecification.inheritedModel`, `AiModelSpecification.modelContractVersionHistory`, `AiModelSpecification.modelDataSheet`, `AiModelSpecification.modelEvaluationData`, `AiModelSpecification.modelSpecificationHistory`, `AiModelSpecification.modelTrainingData`, `characteristic.value`, `Event.event`, `event.value`, `analyticCharacteristic.value` | `AiModel.serviceRelationship.service.serviceRelationship.service`, `AiModel.supportingService.serviceRelationship.service` |
| tmf921/4.0.0 | 5 | 0 | tidak ada |  |
| tmf921/5.0.0 | 33 | 6 | `characteristic.value`, `expression.expressionValue` (objek di satu bentuk, bukan objek di bentuk lain), `expressionValue.value` (objek di satu bentuk, bukan objek di bentuk lain) |  |
| tmf924/4.0.0 | 75 | 18 | `featureCharacteristic.value`, `serviceCharacteristic.value`, `ServiceRelationshipCharacteristic.value` | `Tmf5GSliceService.serviceRelationship.service.serviceRelationship.service`, `Tmf5GSliceService.supportingService.serviceRelationship.service` |
| tmf931/5.0.0 | 52 | 2 | `request.body`, `response.body` |  |
| tmf931/5.1.2 | 72 | 3 | `countryCode.value`, `request.body`, `response.body` |  |
| tmf931/5.2.1 | 77 | 2 | `request.body`, `response.body` |  |
| tmf936/5.0.0 | 22 | 0 | tidak ada |  |
| tmf937/5.0.0 | 1 | 0 | tidak ada |  |
