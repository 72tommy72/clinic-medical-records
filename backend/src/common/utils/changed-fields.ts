/**
 * The fields a request actually sent, for the audit log. Validated DTOs are class
 * instances that may carry every declared property (undefined when not sent).
 */
export function changedFields(dto: object): string[] {
  return Object.entries(dto)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
}
