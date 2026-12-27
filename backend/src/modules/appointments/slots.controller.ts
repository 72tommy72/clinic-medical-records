import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import { AppointmentsService } from './appointments.service';
import { DaySlotsResponse } from './dto/appointment.response';
import { SlotsQueryDto } from './dto/slots-query.dto';

@ApiTags('Doctors')
@Controller('doctors')
export class SlotsController {
  constructor(private readonly appointments: AppointmentsService) {}

  /** A doctor's slots for one day, each marked available or not. Public, like the directory. */
  @Public()
  @Get(':id/slots')
  slots(
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: SlotsQueryDto,
  ): Promise<DaySlotsResponse> {
    return this.appointments.daySlots(id, query.date);
  }
}
