const express = require('express');
const { Pool } = require('pg');
const cors = require('cors'); // Importamos o CORS
const app = express();
const port = process.env.PORT || 3000; // O Render define a porta

app.use(cors()); // Habilita o CORS para todos os pedidos
app.use(express.json());

// --- Configuração do Banco de Dados ---
// O Render irá fornecer este URL através de uma Variável de Ambiente
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL não está definida!");
  process.exit(1);
}

const pool = new Pool({
  connectionString: connectionString,
  ssl: {
    rejectUnauthorized: false // Necessário para conexões no Render
  }
});

pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error("Erro ao conectar ao PostgreSQL:", err.stack);
  } else {
    console.log("Conexão com PostgreSQL bem-sucedida em:", res.rows[0].now);
  }
});

// --- ROTAS DA API ---

// Rota de teste
app.get('/', (req, res) => {
  res.send('API do SWOT Pro está no ar!');
});

// Rota para criar um item SWOT
app.post('/api/analyses/:analysis_id/items', async (req, res) => {
  const { analysis_id } = req.params;
  const { quadrant, description } = req.body;

  if (!quadrant || !description) {
    return res.status(400).json({ error: 'Quadrante e descrição são obrigatórios.' });
  }

  try {
    const query = `
      INSERT INTO SWOT_Items (analysis_id, quadrant, description)
      VALUES ($1, $2, $3)
      RETURNING *;
    `;
    const result = await pool.query(query, [analysis_id, quadrant, description]);
    res.status(201).json(result.rows[0]);

  } catch (err) {
    console.error(err.stack);
    res.status(500).json({ error: 'Erro de servidor ao salvar item.' });
  }
});

// Rota para criar uma Ação (e links)
app.post('/api/analyses/:analysis_id/actions', async (req, res) => {
  const { analysis_id } = req.params;
  const { description, strategy_type, linked_item_ids } = req.body;

  if (!description || !strategy_type || !linked_item_ids || linked_item_ids.length < 2) {
    return res.status(400).json({ error: 'Descrição, tipo e pelo menos 2 links são obrigatórios.' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const actionQuery = `
      INSERT INTO Actions (analysis_id, description, strategy_type)
      VALUES ($1, $2, $3)
      RETURNING action_id;
    `;
    const actionResult = await client.query(actionQuery, [analysis_id, description, strategy_type]);
    const newActionId = actionResult.rows[0].action_id;

    const linkQueries = linked_item_ids.map(itemId => {
      return client.query(
        'INSERT INTO Action_SWOT_Links (action_id, item_id) VALUES ($1, $2)',
        [newActionId, itemId]
      );
    });
    
    await Promise.all(linkQueries);
    await client.query('COMMIT');

    const newAction = {
      action_id: newActionId,
      analysis_id: analysis_id,
      description: description,
      strategy_type: strategy_type,
      linked_item_ids: linked_item_ids
    };

    res.status(201).json(newAction);

  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err.stack);
    res.status(500).json({ error: 'Erro de servidor ao salvar ação.' });
  } finally {
    client.release();
  }
});


app.listen(port, () => {
  console.log(`API Server rodando na porta ${port}`);
});