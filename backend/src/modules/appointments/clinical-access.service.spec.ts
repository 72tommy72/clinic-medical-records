import { NotFoundException } from '@nestjs/common';
import { Role } from '../../common/constants/role.enum';
import type { Actor } from '../../common/types/authenticated-user';
import type { AppointmentsService } from './appointments.service';
import { ClinicalAccessService } from './clinical-access.service';

describe('ClinicalAccessService', () => {
  const hasCareRelation = jest.fn();
  const access = new ClinicalAccessService({
    hasCareRelation,
  } as unknown as AppointmentsService);
  const actor = (role: Role, extra: Partial<Actor> = {}): Actor => ({
    id: 'u',
    role,
    sessionId: 's',
    ...extra,
  });

  beforeEach(() => hasCareRelation.mockReset());

  it('admins can read any patient', async () => {
    await expect(access.canReadPatient(actor(Role.Admin), 'p1')).resolves.toBe(
      true,
    );
  });

  it('patients can read only themselves', async () => {
    await expect(
      access.canReadPatient(actor(Role.Patient, { patientId: 'p1' }), 'p1'),
    ).resolves.toBe(true);
    await expect(
      access.canReadPatient(actor(Role.Patient, { patientId: 'p2' }), 'p1'),
    ).resolves.toBe(false);
  });

  it('doctors can read patients they treat', async () => {
    hasCareRelation.mockResolvedValue(true);
    await expect(
      access.canReadPatient(actor(Role.Doctor, { doctorId: 'd1' }), 'p1'),
    ).resolves.toBe(true);
    expect(hasCareRelation).toHaveBeenCalledWith('d1', 'p1');
    hasCareRelation.mockResolvedValue(false);
    await expect(
      access.canReadPatient(actor(Role.Doctor, { doctorId: 'd1' }), 'p2'),
    ).resolves.toBe(false);
  });

  it('answers 404 rather than 403 when access is denied', async () => {
    await expect(
      access.assertCanReadPatient(
        actor(Role.Patient, { patientId: 'p2' }),
        'p1',
      ),
    ).rejects.toThrow(NotFoundException);
  });
});
