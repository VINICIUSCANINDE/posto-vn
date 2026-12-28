# Decisões do dono

## 12/11/2026: tanque, cancelamento e busca nos seletores

- Há um tanque por combustível cadastrado, e todo abastecimento novo desconta do tanque do combustível escolhido.
- Se o abastecimento passar do saldo, ele é gravado e o sistema avisa; o saldo pode ficar negativo. A medição da entrega e a da bomba raramente batem, e bloquear pararia o colaborador na pista.
- O administrador cancela qualquer abastecimento e o colaborador cancela os próprios, sem prazo. O motivo é obrigatório e nada é apagado.
- "Pesquisar por placa nas peças e nos carros" quer dizer buscar digitando dentro dos seletores: peça, placa de destino, saída com sobra, filtro por veículo, veículo do lançamento e do contrato. As listas já tinham campo de busca.
- Premissas aceitas no plano: o colaborador também registra chegada de combustível, o saldo inicial entra como a primeira chegada, abastecimentos anteriores não descontam do tanque e chegada não é editada nem cancelada nesta versão.

## 13/11/2026: cancelar chegada de combustível

- Uma chegada de 5.000 L foi gravada como 5 L: o campo numérico lia "5.000" como cinco com três casas decimais. O campo agora lê o ponto como separador de milhar e mostra quantos litros serão gravados. Depois disso a mesma chegada foi lançada duas vezes.
- Chegada lançada errado pode ser cancelada, com motivo, como o abastecimento: o administrador cancela qualquer chegada e o colaborador só as próprias. Nada é apagado.
- As chegadas erradas de 12 e 13/11 ficam como estão até o dono cancelá-las pelo sistema.

## 16/12/2026: ordem de serviço na Oficina

- Pedido de 11/12: abrir uma ordem quando o carro chega, puxar o carro pela placa e colocar nela as peças cadastradas que ele for pegando.
- A peça baixa do estoque ao ser lançada na ordem. A ordem só tem dois estados, aberta e concluída, e a concluída não recebe mais peças.
- A ordem guarda número, veículo, data de entrada, defeito e peças. Mão de obra e valores ficaram de fora.
- Administrador e colaborador usam a ordem, como no resto da Oficina.
- Escolhas feitas na implementação, ainda sem confirmação do cliente: uma ordem aberta por veículo, sem reabrir nem cancelar.

## 28/12/2026: trava contra abastecimento duplicado

- Mesmo veículo, mesmo km e mesma quantidade é duplicado e não grava, em qualquer data ou combustível. Com km diferente, grava. O cancelado não conta.
- Veículo com odômetro que não marca é lançado sempre com o mesmo km. Marcado como "Odômetro não marca" no cadastro, ele fica fora da trava.

## 28/12/2026: só o combustível da garagem desconta do tanque

- Diesel e gasolina são abastecidos fora da garagem; só o Diesel S10 interno desconta do tanque. Substitui a regra de 12/11, de um tanque por combustível.

## 28/12/2026: esqueci a senha com código

- "Esqueci minha senha" envia por e-mail um código de 6 números, no lugar do link.
