import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLINICAL_ROLES, Role } from '../../common/constants/role.enum';
import type { Actor } from '../../common/types/authenticated-user';
import { AppointmentsService } from './appointments.service';

/**
 * The single rule for reading a patient's clinical record:
 * - the patient themself,
 * - a doctor who treats them (has a non-cancelled appointment with them),
 * - an admin.
 * Everyone else gets 404, so the existence of records is not revealed.
 */
/**
 * Second line of defence behind the route's @Roles: list endpoints treat "not a
 * patient, not a doctor" as an admin, so any other role must never reach them.
 */
export function assertClinicalRole(actor: Actor): void {
  if (!CLINICAL_ROLES.includes(actor.role)) {
    throw new ForbiddenException(
      'You do not have permission to perform this action',
    );
  }
}

@Injectable()
export class ClinicalAccessService {
  constructor(private readonly appointments: AppointmentsService) {}

  async canReadPatient(actor: Actor, patientId: string): Promise<boolean> {
    switch (actor.role) {
      case Role.Admin:
        return true;
      case Role.Patient:
        return actor.patientId === patientId;
      case Role.Doctor:
        return (
          !!actor.doctorId &&
          this.appointments.hasCareRelation(actor.doctorId, patientId)
        );
      default:
        return false;
    }
  }

  async assertCanReadPatient(
    actor: Actor,
    patientId: string,
    notFound = 'Patient not found',
  ) {
    if (!(await this.canReadPatient(actor, patientId)))
      throw new NotFoundException(notFound);
  }
}
