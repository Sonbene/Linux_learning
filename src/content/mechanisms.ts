export const mechanics = [
  {id:'fd',title:'File descriptor và open file description',summary:'Thử open, dup, read và close để thấy offset nào được chia sẻ.',lessons:['t01','t06','t11','t12'],source:'https://man7.org/linux/man-pages/man2/dup.2.html'},
  {id:'vchar',title:'Character device: đường ghi dữ liệu',summary:'Theo dõi count, giới hạn buffer, copy_from_user và giá trị trả về.',lessons:['t11','t12','t13','t16'],source:'https://docs.kernel.org/6.12/kernel-hacking/hacking.html'},
  {id:'ring',title:'Ring buffer và producer/consumer',summary:'Thực hiện enqueue/dequeue qua biên mảng và kiểm chứng thứ tự FIFO.',lessons:['t03','t07','t14','t43'],source:'https://docs.kernel.org/6.12/core-api/circular-buffers.html'},
  {id:'mask',title:'Thanh ghi và bitmask',summary:'Đặt, xóa, đảo và đọc từng bit; theo dõi hexadecimal và binary.',lessons:['t04','t17','t26','t34'],source:'https://docs.kernel.org/6.12/driver-api/device-io.html'},
  {id:'mmu',title:'MMU và phép dịch địa chỉ',summary:'Tách virtual page number, page offset và physical frame number.',lessons:['t04','t05','t06','t37'],source:'https://docs.kernel.org/6.12/mm/page_tables.html'},
  {id:'debounce',title:'GPIO bounce và debounce',summary:'Quan sát raw edges, candidate, stable state và cửa sổ thời gian.',lessons:['t17','t18','t20','t38'],source:'https://docs.kernel.org/6.12/userspace-api/gpio/gpio-v2-get-line-ioctl.html'},
  {id:'pwm',title:'PWM: period, duty cycle và frequency',summary:'Điều chỉnh tín hiệu số và đọc thời gian mức cao/thấp.',lessons:['t29','t30','t36'],source:'https://docs.kernel.org/6.12/driver-api/pwm.html'},
] as const
export type MechanismId=typeof mechanics[number]['id']
export function relatedMechanisms(lesson:string) { return mechanics.filter(m=>(m.lessons as readonly string[]).includes(lesson)) }
