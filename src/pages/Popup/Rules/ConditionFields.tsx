import React from 'react';
import { Button, Form, Input, Radio, Select } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import {
  groupingOperatorNeedsValue,
  groupingOperators,
  readGroupingConditions,
  type GroupingCondition,
  type GroupingConditions,
  type GroupingField,
  type GroupingOperator,
} from '@/common/groupingRules';
import { useI18n, type TranslationKey } from '@/common/i18n';

const fieldLabels: Record<GroupingField, TranslationKey> = {
  title: 'groupingFieldTitle',
  domain: 'domain',
  url: 'groupingFieldUrl',
  path: 'groupingFieldPath',
  query: 'groupingFieldQuery',
  fragment: 'groupingFieldFragment',
};

const operatorLabels: Record<GroupingOperator, TranslationKey> = {
  equals: 'groupingEquals',
  contains: 'groupingContains',
  notContains: 'groupingNotContains',
  startsWith: 'groupingStartsWith',
  endsWith: 'groupingEndsWith',
  regexp: 'regExp',
  domainOrSubdomain: 'groupingDomainOrSubdomain',
  exists: 'groupingExists',
  notExists: 'groupingNotExists',
};

export const defaultGroupingCondition: GroupingCondition = { field: 'domain', operator: 'equals' };

type Translate = ReturnType<typeof useI18n>['t'];

export function describeGroupingCondition(condition: GroupingCondition, t: Translate) {
  const field = fieldLabels[condition?.field];
  const operator = operatorLabels[condition?.operator];
  if (!field || !operator) return '';
  return [t(field), condition.parameter, t(operator), condition.value].filter(Boolean).join(' ');
}

const ConditionFields: React.FC = () => {
  const { t } = useI18n();
  const form = Form.useFormInstance<GroupingConditions>();
  const conditions = Form.useWatch('conditions', form) as GroupingCondition[] | undefined;
  const fieldOptions = (Object.keys(fieldLabels) as GroupingField[])
    .map(value => ({ value, label: t(fieldLabels[value]) }));

  return (
    <>
      <Form.Item label={t('groupingConditionMode')} name="conditionMode">
        <Radio.Group className="rule-condition-mode">
          <Radio value="any">{t('groupingConditionAny')}</Radio>
          <Radio value="all">{t('groupingConditionAll')}</Radio>
        </Radio.Group>
      </Form.Item>

      <Form.List name="conditions" rules={[{
        validator: async (_, rows: unknown) => {
          const result = readGroupingConditions(form.getFieldValue('conditionMode'), rows);
          if (!('error' in result)) return;
          const { code, field } = result.error;
          const match = /^conditions\[(\d+)\]\.(parameter|value)$/.exec(field);
          if (!match) throw new Error(t('groupingConditionRequired'));
          const error = code === 'regexp' ? t('groupingConditionRegExpInvalid')
            : code === 'domain' ? t('groupingConditionDomainInvalid')
              : match[2] === 'parameter' ? t('groupingConditionParameterRequired') : t('groupingConditionValueRequired');
          throw new Error(t('groupingConditionRowError', { number: Number(match[1]) + 1, error }));
        },
      }]}>
        {(rows, { add, remove }, { errors }) => (
          <div className="rule-conditions">
            {rows.map(({ key, name }) => {
              const condition = conditions?.[name] ?? form.getFieldValue(['conditions', name]);
              const field = (condition?.field || 'domain') as GroupingField;
              const operators = groupingOperators[field] ?? groupingOperators.domain;
              const needsValue = groupingOperatorNeedsValue(condition?.operator || operators[0]);

              return (
                <div className="rule-condition" key={key} role="group" aria-label={t('groupingConditionNumber', { number: name + 1 })}>
                  <Form.Item name={[name, 'field']}>
                    <Select<GroupingField>
                      aria-label={t('groupingConditionField')}
                      options={fieldOptions}
                      popupMatchSelectWidth={false}
                      onChange={value => form.setFieldValue(['conditions', name], {
                        field: value,
                        operator: groupingOperators[value][0],
                      })}
                    />
                  </Form.Item>
                  <Form.Item name={[name, 'operator']}>
                    <Select<GroupingOperator>
                      aria-label={t('groupingConditionOperator')}
                      options={operators.map(value => ({ value, label: t(operatorLabels[value]) }))}
                      popupMatchSelectWidth={false}
                    />
                  </Form.Item>
                  <Button
                    type="text"
                    icon={<DeleteOutlined />}
                    className="rule-condition-remove"
                    disabled={rows.length === 1}
                    aria-label={t('groupingConditionRemove')}
                    onClick={() => remove(name)}
                  />
                  {field === 'query' && (
                    <Form.Item className="rule-condition-input" name={[name, 'parameter']}>
                      <Input aria-label={t('groupingConditionParameter')} placeholder={t('groupingConditionParameterHint')} />
                    </Form.Item>
                  )}
                  {needsValue && (
                    <Form.Item className="rule-condition-input" name={[name, 'value']}>
                      <Input aria-label={t('groupingConditionValue')} placeholder={t('groupingConditionValue')} />
                    </Form.Item>
                  )}
                </div>
              );
            })}
            <Button className="rule-condition-add" type="dashed" icon={<PlusOutlined />} onClick={() => add({ ...defaultGroupingCondition })}>
              {t('groupingConditionAdd')}
            </Button>
            <Form.ErrorList errors={errors} />
          </div>
        )}
      </Form.List>
    </>
  );
};

export default ConditionFields;
