import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/role.enum';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import type { Paginated } from '../../common/dto/paginated';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { Actor } from '../../common/types/authenticated-user';
import { InviteSentResponse } from '../../common/dto/common.response';
import { SetPatientInsuranceDto } from '../insurance/dto/insurance.dto';
import { ListPatientsQueryDto } from '../patient-records/dto/patient-records.dto';
import {
  PatientContactResponse,
  RegisteredPatientResponse,
  RegisterPatientDto,
  UpdatePatientContactDto,
} from './dto/reception.dto';
import { ReceptionService } from './reception.service';

/**
 * Front desk: find and register patients (contact details only). Appointments are
 * booked, moved and cancelled for any doctor through /appointments.
 */
@ApiTags('Reception')
@ApiBearerAuth()
@Roles(Role.Receptionist, Role.Admin)
@Controller('reception/patients')
export class ReceptionController {
  constructor(private readonly reception: ReceptionService) {}

  /** Search by the start of a name, email or phone number. */
  @Get()
  @ApiPaginatedResponse(PatientContactResponse)
  search(
    @CurrentUser() actor: Actor,
    @Query() query: ListPatientsQueryDto,
  ): Promise<Paginated<PatientContactResponse>> {
    return this.reception.search(actor, query);
  }

  @Get(':id')
  get(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<PatientContactResponse> {
    return this.reception.get(actor, id);
  }

  /**
   * Corrects contact details (name, phone, gender, date of birth, language). The email
   * can be added or changed only until the patient activates their account; a new
   * email gets a fresh invitation (`inviteSent`).
   */
  @Patch(':id')
  updateContact(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdatePatientContactDto,
  ): Promise<RegisteredPatientResponse> {
    return this.reception.updateContact(actor, id, dto);
  }

  /** Emails a fresh set-password code to a patient who hasn't activated their account. */
  @Post(':id/invite')
  @HttpCode(HttpStatus.OK)
  resendInvite(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<InviteSentResponse> {
    return this.reception.resendInvite(actor, id);
  }

  /** The patient's insurance card, as checked at the desk (replaces any card on file). */
  @Put(':id/insurance')
  setInsurance(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SetPatientInsuranceDto,
  ): Promise<PatientContactResponse> {
    return this.reception.setInsurance(actor, id, dto);
  }

  @Delete(':id/insurance')
  removeInsurance(
    @CurrentUser() actor: Actor,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<PatientContactResponse> {
    return this.reception.removeInsurance(actor, id);
  }

  /**
   * Registers a walk-in patient (email optional); with an email they get a code to set
   * a password (409 if the email already has an account).
   */
  @Post()
  register(
    @CurrentUser() actor: Actor,
    @Body() dto: RegisterPatientDto,
  ): Promise<RegisteredPatientResponse> {
    return this.reception.register(actor, dto);
  }
}
