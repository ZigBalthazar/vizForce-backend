import { ApiProperty } from '@nestjs/swagger';
import { ReadEntity } from '../read.entity';

export class PaginatedReadsDto {
  @ApiProperty({ type: [ReadEntity] }) items!: ReadEntity[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() pages!: number;
}
